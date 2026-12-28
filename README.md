# @mrhaugen/supabase-auth

Sign-in with Supabase for SvelteKit 3 apps. It answers one question: who is this, and are they signed in. Memberships,
roles, onboarding, pages and texts stay in the app.

- Identity comes from the signature of the access token (`getClaims()`), never from what the cookie says.
- Session cookies are `httpOnly` unless the app asks for a client in the browser.
- Sign-in with a one-time code by email, with a lock after five wrong codes.
- Guards for pages and for remote functions, a safe `next`, and a sign-out that cleans up.

Version 0.1.0. The API may change before 1.0.

## Install

```sh
pnpm add github:mrHaugen/supabase-auth#v0.1.0 @supabase/supabase-js
```

It needs `@sveltejs/kit` 3 with remote functions turned on (`experimental: { remoteFunctions: true }` in the
`sveltekit()` plugin options), `svelte` 5 and `@supabase/supabase-js` 2. Nothing is built at install.

## Setup

**1. The hook.** The app hands over the address of the project and its two keys. The secret key is named in this one
server file and nowhere else.

```ts
// src/hooks.server.ts
import { protect, supabaseAuth } from '@mrhaugen/supabase-auth';
import { sequence } from '@sveltejs/kit/hooks';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

export const handle = sequence(
	supabaseAuth<Database>({
		url: PUBLIC_SUPABASE_URL,
		publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		secretKey: SUPABASE_SECRET_KEY
	}),
	protect({ groups: ['(app)'] }) // pages in (app): to /login?next=…
);
```

```ts
// src/app.d.ts
import type { AuthLocals } from '@mrhaugen/supabase-auth';

declare global {
	namespace App {
		interface Locals extends AuthLocals<Database> {}
	}
}
```

`locals.supabase` is the Supabase client of the request. `locals.auth` is null or
`{ userId, email, signedInAt, signedInWith, isAnonymous }`, all from verified claims.

**2. The layout.** `data.user` is `{ id, email }` or null. No cookie or token goes into page data.

```ts
// src/routes/+layout.server.ts
export { load } from '@mrhaugen/supabase-auth/layout-server';
```

**3. The login page.** Two forms, which also work without JavaScript. They answer with a word, and the app writes the
texts: `{ ok: true, email }`, or `{ ok: false, email, error }` where `error` is `invalidEmail`, `invalidCode`,
`wrongCode`, `locked` (with `minutes`), `notAllowed` or `tryAgain`. A correct code redirects to the `next` of the login
page's address when it is a safe path on the site, else to `afterLogin`.

```ts
// src/routes/login/login.remote.ts
import { sendCode, verifyCode } from '@mrhaugen/supabase-auth';
import { form } from '$app/server';

export const requestCode = form(sendCode.schema, sendCode({ newUsers: 'invited' }));
export const checkCode = form(verifyCode.schema, verifyCode({ afterLogin: '/app' }));
```

The fields are `email` for the first form, and `email` and `code` for the second. `test-app/src/routes/login` has a
page that uses them.

**4. The app's own remote functions.** `protect` covers pages only. A remote call names its page in a header the caller
writes, so every remote function that needs a sign-in checks for itself and answers 401:

```ts
// src/lib/server/authed.ts
import { authed } from '@mrhaugen/supabase-auth';
export const { query: authedQuery, command: authedCommand, form: authedForm } = authed();
```

```ts
import { optionalUser, requireUser, signOut } from '@mrhaugen/supabase-auth';

const user = requireUser(); // page: redirect to login; remote call: 401
const maybe = optionalUser(); // null when nobody is signed in
export const signOutForm = form(signOut({ to: '/' })); // POST only
```

**5. The database.** Copy `supabase/migrations/20261228000000_mrhaugen_auth.sql` from the package into the app's
migrations (keep or change the timestamp) and apply it as any other migration. It is safe to apply when the objects
exist. It makes the schema `mrhaugen_auth` and four functions named `mrhaugen_auth_…`, for `service_role` only.

**6. Supabase.** The email template for the magic link must show the code: `{{ .Token }}`. Set `otp_expiry = 600`
(ten minutes) and sign tokens with an asymmetric key, so they are checked without a request to Supabase.

## Options

| `supabaseAuth()`        |                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `url`, `publishableKey` | The project and its publishable key.                                                                          |
| `secretKey`             | Used on the server for the lock and for replacing a code, nothing else.                                       |
| `browserClient`         | `true`: the cookies are readable by scripts, for a Supabase client in the browser. Default `false`: httpOnly. |
| `siteHint: { domain? }` | Sets `signed_in=1` while someone is signed in, for a website on `domain`. No token, no access.                |
| `loginPath`             | Default `/login`.                                                                                             |

| Elsewhere                                 |                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `protect({ groups })`                     | Route groups that need a sign-in.                                                                 |
| `allowAnonymous`                          | On `protect`, `requireUser`, `optionalUser` and `authed`. Anonymous users are refused by default. |
| `sendCode({ newUsers })`                  | `'all'`, `'invited'` (only users that exist) or a function: the app's own list.                   |
| `verifyCode({ afterLogin, newUsers })`    | Pass the same function as `newUsers` here: it is asked again after a correct code.                |
| `signOut({ to })`                         | Default `/`.                                                                                      |
| `safeNext(next, { fallback, loginPath })` | The one function that decides where a `next` may lead.                                            |
| `isSignedInHint(cookies)`                 | Whether the hint cookie is set. A hint only.                                                      |

With `browserClient: true`, add the load that makes the client, in the browser only:

```ts
// src/routes/+layout.ts
import { browserClient } from '@mrhaugen/supabase-auth/layout';
export const load = browserClient<Database>({
	url: PUBLIC_SUPABASE_URL,
	publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY
});
```

## The lock

Five wrong codes for an address lock it for 15 minutes. The attempt is counted in the database before Supabase sees the
code, so many requests at once get no more tries than one after another. A correct code clears the count, and so does a
day without attempts. When an address is locked, its code is replaced, so the code someone was guessing at stops
working. If the lock cannot be read or written, sign-in is refused with `tryAgain`.

What it does not do:

- Supabase's own verify endpoint is public. Someone with the publishable key can try codes there without passing the
  app. Only Supabase's rate limits and the lifetime of the code protect there, hence `otp_expiry = 600`.
- Anyone can lock an address for 15 minutes by typing five wrong codes for it.
- It does not hide accounts from Supabase's own API: with sign-ups off, its endpoint for sending a code answers
  differently for an address without a user. The package keeps the app's own answers the same.

A code is logged by the server only in dev and only when the Supabase address is local.

## Shared projects

Several apps may share one Supabase project. An account existing there never means access to this app: `'invited'`
means «has a user in the project», not «was invited to this app». An app that shares a project passes a function as
`newUsers` to both `sendCode` and `verifyCode`, and still checks membership itself wherever it reads data. `notAllowed`
is only ever said after a correct code. Run the migration once per project; the lock is shared, which is what you want.

## Sign-out and tokens

`signOut()` ends the session at Supabase and deletes every `sb-` cookie, also when Supabase does not answer. An access
token already handed out is valid until it runs out (`jwt_expiry`), as the price of checking it without a request.

## Tests

```ts
import { signIn } from '@mrhaugen/supabase-auth/testing';
await signIn(page.context(), { supabaseUrl, publishableKey, secretKey, baseURL, email: 'kari@example.com' });
```

It only runs against a local Supabase stack. The commands of this repo are in `CLAUDE.md`.

## Licence

MIT
