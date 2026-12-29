# @mrhaugen/supabase-auth

Sign-in with Supabase for SvelteKit 3 apps. It answers one question: who is this, and are they signed in. Memberships,
roles, onboarding, pages and texts stay in the app.

- Identity comes from the signature of the access token (`getClaims()`), never from what the cookie says.
- Only a session that proves the mailbox counts: one started with a code or a link Supabase sent to the address.
- Session cookies are `httpOnly` unless the app asks for a client in the browser.
- Sign-in with a one-time code by email, with a lock after five wrong codes.
- Guards for pages and for remote functions, a safe `next`, and a sign-out that cleans up.

Version 0.5.0. The API may change before 1.0. `CHANGELOG.md` says what an app on an older version must change.

## Install

```sh
pnpm add github:mrHaugen/supabase-auth#v0.5.0 @supabase/supabase-js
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

**`protect` is asked when a request reaches the server, and only then.** A page asked for by its address always
does. A link inside the app does not when the page it leads to has no load on the server: the browser changes page by
itself, the hook does not run, and a visitor sees the page without its data. (The data is safe either way: remote
functions and loads check for themselves.) Give the group a server load, which makes the browser ask the server when
it goes into the group, and let that load ask too:

```ts
// src/routes/(app)/+layout.server.ts
import { requireUser } from '@mrhaugen/supabase-auth';

export const load = () => {
	requireUser(); // a link into the group: to /login?next=…, as `protect` does for the address
};
```

It is asked when the browser goes into the group, not again for each page inside it: a session that ends while the
visitor is there is met by the next load or remote function that asks.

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

**The app's own text for the 503.** Both error pages are the app's, and both know the status. `+error.svelte` asks
`page.status`:

```svelte
<!-- src/routes/+error.svelte -->
<script lang="ts">
	import { page } from '$app/state';
</script>

{#if page.status === 503}
	<h1>We cannot check who you are right now. Try again in a moment.</h1>
{:else}
	<h1>{page.status} {page.error?.message}</h1>
{/if}
```

`src/error.html` is one file for every status and runs no code. SvelteKit writes the status into it, so the status can
pick the text:

```html
<!-- src/error.html -->
<style>
	[data-status='503'] .other,
	body:not([data-status='503']) .outage {
		display: none;
	}
</style>
<body data-status="%sveltekit.status%">
	<h1 class="outage">We cannot check who you are right now. Try again in a moment.</h1>
	<h1 class="other">%sveltekit.status% %sveltekit.error.message%</h1>
</body>
```

A request that does not ask for HTML (`fetch` without an `accept` header) gets the 503 as JSON from SvelteKit, not this
page. A hook of the app's own that reads who is signed in asks `authUnavailable()` to tell nobody from an outage, see
[Sign-out and tokens](#sign-out-and-tokens).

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

With a function as `newUsers`, only an address on the list is sent to Supabase, so only such an address can meet an
outage there. `tryAgain` would then say «this address is on the list». It is answered as an address outside the list
is, `{ ok: true }` at the same time, and the server logs the warning. With `'invited'` and `'all'` every address is
sent to Supabase, and an outage asks them all to try again. A list that throws is `tryAgain` for everyone.

An app whose access list is keyed on the user id, not the address, says no after a correct code with `allow`:

```ts
export const checkCode = form(
	verifyCode.schema,
	verifyCode({ afterLogin: '/app', allow: ({ userId, email }) => isMember(userId) })
);
```

It is asked with the user of the token Supabase answered with. Anything but `true` ends the session just made, removes
the cookies and answers `notAllowed`; if it throws, the same and `tryAgain`. A wrong code never reaches it.

**A correct code is used up when `allow` throws**, and when the list of `newUsers` throws in `verifyCode`: Supabase
took the code before the app was asked. Typing it again gives `wrongCode`, and counts as an attempt. So on the code
step, let the text for `tryAgain` offer a new code, and keep `allow` to something that seldom fails. (The other ways
to `tryAgain` there, a lock that cannot be read and a Supabase that cannot be reached, leave the code as it was.)

What `newUsers`, `allow` and `allowNext` throw is the app's: the message can hold the address of a database or of a
person. The server logs which function failed and the name and the code of the error, never the message. An app that
wants the message in its log catches the error itself, logs it and throws it on.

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

**A remote form keeps its answer until the page is loaded again.** Going to another page of the app and back is not
a page load: a visitor who asked for a code, left and comes back to the login page meets the code step, for the address
asked for before. That may be what the app wants. A login page that should start over must see to it itself, by having
the page loaded anew, in the two places it is reached:

```svelte
<!-- src/routes/login/+page.svelte -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { checkCode, requestCode } from './login.remote';

	// Reached by a link or a redirect inside the app (anything but a page load, which is `enter`)
	// with an answer left from before: load the page again. The address, `next` included, is kept.
	afterNavigate(({ type }) => {
		if (type !== 'enter' && (requestCode.result || checkCode.result)) location.reload();
	});
</script>

<!-- On the code step: back to the first step. -->
<a href="/login" data-sveltekit-reload>Use another address</a>
```

A link with `data-sveltekit-reload` loads the page it leads to, so nothing of the old answer is shown first; put it on
the app's own links to the login page too if the short glimpse of the code step before the reload matters. Without
JavaScript every visit is a page load, and the forms start over by themselves.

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
const maybe = optionalUser(); // null when nobody is signed in, and while Supabase cannot say
const outage = authUnavailable(); // true when that null is because Supabase cannot say
export const signOutForm = form(signOut({ to: '/' })); // POST only
```

An endpoint answers for itself too. `requireUser()` would redirect it to the login page, so it asks `optionalUser()`,
and `authUnavailable()` to tell a visitor from an outage:

```ts
// src/routes/api/me/+server.ts
import { authUnavailable, optionalUser } from '@mrhaugen/supabase-auth';
import { error, json } from '@sveltejs/kit';

export function GET() {
	const user = optionalUser();
	if (!user) error(authUnavailable() ? 503 : 401);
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

| `supabaseAuth()`        |                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `url`, `publishableKey` | The project and its publishable key.                                                                                  |
| `secretKey`             | Used on the server for the lock and for replacing a code, nothing else.                                               |
| `schema`                | The schema `locals.supabase` reads and calls functions in. Default `public`. See [Shared projects](#shared-projects). |
| `browserClient`         | `true`: the cookies are readable by scripts, for a Supabase client in the browser. Default `false`: httpOnly.         |
| `siteHint: { domain? }` | Sets `signed_in=1` while someone is signed in, for a website on `domain`. No token, no access.                        |
| `loginPath`             | Default `/login`.                                                                                                     |
| `allowSignInWith`       | Ways to sign in that count besides a code or a link by email: `['password', 'oauth']`, or `'any'`.                    |
| `allowNext`             | `(path) => boolean`: which paths a `next` may lead to. See [Where `next` may lead](#where-next-may-lead).             |

| Elsewhere                                 |                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `protect({ groups })`                     | Route groups that need a sign-in.                                                                 |
| `allowAnonymous`                          | On `protect`, `requireUser`, `optionalUser` and `authed`. Anonymous users are refused by default. |
| `sendCode({ newUsers })`                  | `'all'`, `'invited'` (only users that exist) or a function: the app's own list.                   |
| `sendCode({ answerAfter })`               | The least time before `{ ok: true }` is answered, in ms. Default 1500; not used with `'all'`.     |
| `verifyCode({ afterLogin, newUsers })`    | Pass the same function as `newUsers` here: it is asked again after a correct code.                |
| `verifyCode({ allow })`                   | `({ userId, email }) => boolean`, asked after a correct code. Not `true`: `notAllowed`.           |
| `signOut({ to })`                         | Default `/`.                                                                                      |
| `safeNext(next, { fallback, loginPath })` | The one function that decides where a `next` may lead. It follows `allowNext` and `loginPath`.    |
| `authUnavailable()`                       | `true` while Supabase cannot say who the request is, which `optionalUser()` answers with null.    |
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
gives more than `user` names that type: `browserClient<Database, LayoutServerData>(…)`. An app with a schema of its
own names it here too, see [Shared projects](#shared-projects).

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
`true` allows a path. `safeNext` reads the rule from the request, and the `loginPath` of the hook with it, so call it
where SvelteKit knows the request: a load, an action, a remote function, a hook after `supabaseAuth()`. A `loginPath`
passed to `safeNext` itself still wins.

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

**A schema of its own.** Apps that share a project often keep their tables apart, each in a schema of its own. Such an
app names its schema on the hook, and `locals.supabase` reads tables and calls functions there instead of in `public`:

```ts
// src/hooks.server.ts
supabaseAuth<Database>({ url, publishableKey, secretKey, schema: 'shop' });
```

```ts
// src/app.d.ts: `from()` and `rpc()` know the tables and functions of `shop`
interface Locals extends AuthLocals<Database, 'shop'> {}
```

```ts
// src/routes/+layout.ts, with `browserClient: true`: the name in the type and in the option
export const load = browserClient<Database, 'shop'>({ url, publishableKey, schema: 'shop' });
// with data of the app's own from `+layout.server.ts`:
// browserClient<Database, 'shop', LayoutServerData>({ …, schema: 'shop' })
```

The name is written in each place: the option decides where the client reads, the type what TypeScript knows, and
nothing ties the hook to `app.d.ts`. An app without a `Database` type passes the option alone. An app that names no
schema writes what it wrote before, and reads `public`.

- The schema must be among those the project's API exposes (`[api] schemas` in `config.toml`, «Exposed schemas» in the
  dashboard), and the roles `anon` and `authenticated` need `usage` on it. Row level security is the app's, as in
  `public`.
- A table of another schema is still within reach: `locals.supabase.schema('public').from(…)`.
- **The lock stays in `public`.** The migration puts its four functions there, and the package calls them there with a
  client of its own, whatever the app's schema is. Do not move them, and keep `public` among the exposed schemas.
- Sign-in itself has no schema: users, sessions and codes are the project's.

## Sign-out and tokens

`signOut()` ends the session at Supabase and deletes every `sb-` cookie, also when Supabase does not answer. An access
token already handed out is valid until it runs out (`jwt_expiry`), as the price of checking it without a request.

An outage is not a sign-out. When a token must be refreshed and Supabase cannot be reached, or answers 5xx or 429, the
request tries for about a second and then keeps the cookies as they are. The token that ran out is not trusted:
`protect` and `requireUser()` answer 503, for pages and for remote calls, and `optionalUser()` gives null. A refresh
token Supabase refuses is a sign-out, as before. The 503 of `protect` is shown with `src/error.html`, that of
`requireUser()` in a load with `+error.svelte`.

`optionalUser()` gives null for a visitor too. `authUnavailable()` tells the two apart: `true` only while Supabase
cannot say who the request is. It works wherever SvelteKit knows the request: a load, an endpoint, a remote function,
and a hook of the app's own after `supabaseAuth()`:

```ts
const own: Handle = ({ event, resolve }) => {
	const user = optionalUser();
	if (!user && authUnavailable()) {
		// Not «signed out»: do not clear what the app keeps for the user, do not send them to sign up.
	}
	return resolve(event);
};

export const handle = sequence(supabaseAuth({ … }), own, protect({ groups: ['(app)'] }));
```

A token that has not run out is checked without Supabase, so its user is signed in through an outage and
`authUnavailable()` is false.

A sign-out never waits long for Supabase: `signOut()` gives it three seconds, and so does `verifyCode` when it ends
the session of a user the app refused. The cookies are removed either way.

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
