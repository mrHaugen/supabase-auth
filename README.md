# @mrhaugen/supabase-auth

Sign-in with Supabase for SvelteKit 3 apps. It answers one question: who is this, and are they signed in. Memberships,
roles, onboarding, pages and texts stay in the app.

- Identity comes from the signature of the access token (`getClaims()`), never from what the cookie says.
- Only a session that proves the mailbox counts: one started with a code or a link Supabase sent to the address.
- Session cookies are `httpOnly` unless the app asks for a client in the browser.
- Sign-in with a one-time code by email, with a lock after five wrong codes.
- Guards for pages and for remote functions, a safe `next`, and a sign-out that cleans up.

Version 0.3.0. The API may change before 1.0. `CHANGELOG.md` says what an app on an older version must change.

## Install

```sh
pnpm add github:mrHaugen/supabase-auth#v0.3.0 @supabase/supabase-js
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
		// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- it only extends
		interface Locals extends AuthLocals<Database> {}
	}
}
```

`locals.supabase` is the Supabase client of the request. `locals.auth` is null or
`{ userId, email, signedInAt, signedInWith, isAnonymous }`: what the verified token says, also for a session that does
not count (see [Which sessions count](#which-sessions-count)). Whether someone is signed in is a question for
`requireUser()` and `optionalUser()`.

`protect` refuses by throwing in the hook: a redirect to the login page, or a 503 while Supabase cannot say who the
visitor is (see [Sign-out and tokens](#sign-out-and-tokens)). SvelteKit answers what a hook throws by itself, which an
app must know in two places:

- **Two error pages.** The 503 of `protect` is shown with `src/error.html`, not `+error.svelte`: no layout and no load
  has run. The 503 of `requireUser()` in a load is shown with `+error.svelte`. An app needs both.
- **The app's own hooks.** What `protect` throws never comes back through the hooks as a response. In a hook before it,
  `await resolve(event)` throws; a hook after it does not run. A header the app sets on the response in its own hook is
  therefore on every page, and not on the 303 or the 503 of `protect`. (What `requireUser()` throws in a load or a
  remote function does come back as a response.)

A hook that sets headers goes first, so that it gets every response there is, also those `supabaseAuth()` has marked
`private, no-store`:

```ts
const headers: Handle = async ({ event, resolve }) => {
	const response = await resolve(event); // throws when `protect` refuses: the lines below do not run
	response.headers.set('x-frame-options', 'DENY');
	return response;
};

export const handle = sequence(headers, supabaseAuth({ … }), protect({ groups: ['(app)'] }));
```

No order puts the header on what `protect` throws. A header that must be on every answer of the site (HSTS,
`x-content-type-options`, `x-frame-options`) is set where the app is hosted, which also covers files and the answers
SvelteKit gives by itself. Do not catch the redirect in the hook and answer it with a `Response` of your own: SvelteKit
puts the cookies of the request only on answers it makes, so the cookies `supabaseAuth()` wrote would be lost.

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

The first form answers `{ ok: true }` whether a code went out or not, so the page tells nothing about accounts. When
Supabase sent none, the server logs a warning with Supabase's error code, never the address. `tryAgain` is answered
when Supabase cannot be reached and, with `newUsers: 'all'`, when the whole project has reached its email limit.

The time tells nothing either. An address that gets no code is answered at once, one that gets an email when it is
sent. So unless everyone gets a code (`newUsers: 'all'`), `{ ok: true }` is answered no sooner than 1500 ms after the
form came in, whatever happened. `sendCode({ answerAfter })` changes the time: keep it above what Supabase takes to
send an email, since a slower answer is not cut short. Show the visitor that the form is working meanwhile.

An app whose access list is keyed on the user id, not the address, says no after a correct code with `allow`:

```ts
export const checkCode = form(
	verifyCode.schema,
	verifyCode({ afterLogin: '/app', allow: ({ userId, email }) => isMember(userId) })
);
```

It is asked with the user of the token Supabase answered with. Anything but `true` ends the session just made, removes
the cookies and answers `notAllowed`; if it throws, the same and `tryAgain`. A wrong code never reaches it.

A visitor who is signed in already is sent on by the page itself. Ask `optionalUser()`, not `locals.auth`, which also
shows sessions the guards refuse and would send such a visitor back and forth:

```ts
// src/routes/login/+page.server.ts
import { optionalUser, safeNext } from '@mrhaugen/supabase-auth';
import { redirect } from '@sveltejs/kit';

export function load({ url }) {
	if (optionalUser()) redirect(303, safeNext(url.searchParams.get('next'), { fallback: '/app' }));
}
```

A remote form keeps its answer for as long as the page's JavaScript lives: a visitor who leaves the login page and
comes back meets the code step again. Give them a link that loads the page anew:
`<a href="/login" data-sveltekit-reload>`.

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

An endpoint answers for itself too. `requireUser()` would redirect it to the login page, so it asks `optionalUser()`:

```ts
// src/routes/api/me/+server.ts
import { optionalUser } from '@mrhaugen/supabase-auth';
import { error, json } from '@sveltejs/kit';

export function GET() {
	const user = optionalUser();
	if (!user) error(401, 'Unauthorized');
	return json({ email: user.email });
}
```

**5. The database.** Copy `supabase/migrations/20261228000000_mrhaugen_auth.sql` from the package into the app's
migrations (keep or change the timestamp) and apply it as any other migration. It is safe to apply when the objects
exist. It makes the schema `mrhaugen_auth` and four functions named `mrhaugen_auth_…`, for `service_role` only.

**6. Supabase.** Two email templates must show the code, `{{ .Token }}`: the magic link one and the confirm sign-up
one, which a new user gets while email confirmation is on (the default). Set `otp_expiry = 600` (ten minutes) and sign
tokens with an asymmetric key, so they are checked without a request to Supabase. With confirmation on, the built-in
email service sends 2 emails an hour for the whole project: use custom SMTP.

## Options

| `supabaseAuth()`        |                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `url`, `publishableKey` | The project and its publishable key.                                                                          |
| `secretKey`             | Used on the server for the lock and for replacing a code, nothing else.                                       |
| `browserClient`         | `true`: the cookies are readable by scripts, for a Supabase client in the browser. Default `false`: httpOnly. |
| `siteHint: { domain? }` | Sets `signed_in=1` while someone is signed in, for a website on `domain`. No token, no access.                |
| `loginPath`             | Default `/login`.                                                                                             |
| `allowSignInWith`       | Ways to sign in that count besides a code or a link by email: `['password', 'oauth']`, or `'any'`.            |
| `allowNext`             | `(path) => boolean`: which paths a `next` may lead to. See [Where `next` may lead](#where-next-may-lead).     |

| Elsewhere                                 |                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `protect({ groups })`                     | Route groups that need a sign-in.                                                                 |
| `allowAnonymous`                          | On `protect`, `requireUser`, `optionalUser` and `authed`. Anonymous users are refused by default. |
| `sendCode({ newUsers })`                  | `'all'`, `'invited'` (only users that exist) or a function: the app's own list.                   |
| `sendCode({ answerAfter })`               | The least time before `{ ok: true }` is answered, in ms. Default 1500; not used with `'all'`.     |
| `verifyCode({ afterLogin, newUsers })`    | Pass the same function as `newUsers` here: it is asked again after a correct code.                |
| `verifyCode({ allow })`                   | `({ userId, email }) => boolean`, asked after a correct code. Not `true`: `notAllowed`.           |
| `signOut({ to })`                         | Default `/`.                                                                                      |
| `safeNext(next, { fallback, loginPath })` | The one function that decides where a `next` may lead. It follows `allowNext`.                    |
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

Pages then know the types of `data.user` and `data.supabase` (null on the server). An app whose `+layout.server.ts`
gives more than `user` names that type: `browserClient<Database, LayoutServerData>(…)`.

The client tells when the session changes in the browser. When it names another user than the server did, the app runs
the loads again: both layout loads depend on `supabase:auth`. What the client says is a reason to ask the server, never
the answer.

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';

	let { data, children } = $props();

	onMount(() => {
		const listener = data.supabase?.auth.onAuthStateChange((_event, session) => {
			if ((session?.user.id ?? null) !== (data.user?.id ?? null)) void invalidate('supabase:auth');
		});
		return () => listener?.data.subscription.unsubscribe();
	});
</script>
```

## Where `next` may lead

`safeNext` takes any path on the site except the login page. Some apps have paths a fresh sign-in must not be sent to,
such as an OAuth endpoint that redirects on to another site. Such an app names the paths it allows, once:

```ts
supabaseAuth({ …, allowNext: (path) => !path.startsWith('/oauth/') });
```

`verifyCode`, `safeNext`, `protect` and `requireUser()` all follow it: a `next` it refuses gives the fallback, and a
visitor who asks for such a page is sent to the login page without a `next`. The function is asked last, about a path
that passed every other check, so it can refuse more than `safeNext` does, never less. It gets the path as the site
routes it, without query or fragment: `/a/../oauth/x/` and `/%6Fauth/x` are both asked as `/oauth/x`. Only the answer
`true` allows a path. `safeNext` reads the rule from the request, so call it where SvelteKit knows the request: a
load, an action, a remote function.

## Which sessions count

By default a session counts only when it was started with something Supabase sent to the address: a one-time code or a
link from an email. Those are the methods `otp`, `magiclink`, `email/signup`, `invite`, `recovery` and `email_change`
in the `amr` claim of the token. A password, OAuth or any other way proves something else than reading the mail of the
address, so `protect`, `requireUser()`, `optionalUser()` and `authed()` treat such a session as nobody, also after its
token is refreshed. The visitor reaches the login page like anyone else and can sign in with a code.

`otp` is also what Supabase calls a code sent by SMS: the token does not tell the two apart. In a project where sign-in
by phone is on, such a session counts too, though it proves a phone and no mailbox. Leave phone sign-in off in the
project unless the app means to accept it.

An app that wants other ways says so: `supabaseAuth({ allowSignInWith: ['password'] })`, or `'any'`.
`locals.auth.signedInWith` tells how a session was started either way.

One kind of token never counts, whatever `allowSignInWith` says. Supabase Auth can be an OAuth server, and a token it
grants to a client is signed by the project and names the user. It carries `client_id`, and its method is
`oauth_provider/authorization_code`. It was given to another program, not to this browser: pasted into the session
cookie it is nobody, and `locals.auth` is null.

**`locals.supabase` carries the session either way**, and so does a client in the browser: Supabase itself takes the
session as valid. Row level security must therefore not rest on the email address of the token alone. Let it rest on
the user id, in rows the app wrote for a user it had accepted.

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
is only ever said after a correct code. A list keyed on the user id is asked with `allow` of `verifyCode`. Run the
migration once per project; the lock is shared, which is what you want.

## Sign-out and tokens

`signOut()` ends the session at Supabase and deletes every `sb-` cookie, also when Supabase does not answer. An access
token already handed out is valid until it runs out (`jwt_expiry`), as the price of checking it without a request.

An outage is not a sign-out. When a token must be refreshed and Supabase cannot be reached, or answers 5xx or 429, the
request tries for about a second and then keeps the cookies as they are. The token that ran out is not trusted:
`protect` and `requireUser()` answer 503, for pages and for remote calls, and `optionalUser()` gives null. A refresh
token Supabase refuses is a sign-out, as before. The 503 of `protect` is shown with `src/error.html`, that of
`requireUser()` in a load with `+error.svelte`.

## Tests

```ts
import { signIn } from '@mrhaugen/supabase-auth/testing';
await signIn(page.context(), { supabaseUrl, publishableKey, secretKey, baseURL, email: 'kari@example.com' });
```

An app with `browserClient: true` passes `browserClient: true` here too: the client in the browser must be able to read
the cookies. `signInWithPassword` and `signInAnonymously` give sessions to show that they are refused. The helpers only
run against a local Supabase stack. The commands of this repo are in `CLAUDE.md`.

## Licence

MIT
