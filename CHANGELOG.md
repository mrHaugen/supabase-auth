# Changelog

## 0.5.0

What the next app needs: it shares a Supabase project with other apps and keeps its tables in a schema of its own.
Everything is new and optional; an app on 0.4.0 changes nothing.

### Added

- `supabaseAuth({ schema })`: the schema `locals.supabase` reads tables and calls functions in. Default `public`, as
  before. The types follow: `AuthLocals<Database, 'shop'>` gives a client whose `from()` and `rpc()` know the tables
  and functions of `shop`, and `supabaseAuth<Database>({ schema })` takes only the name of a schema of `Database`.
- `browserClient({ schema })` in `/layout`, for the client in the browser:
  `browserClient<Database, 'shop'>({ …, schema: 'shop' })`, and `browserClient<Database, 'shop', LayoutServerData>(…)`
  for an app whose server load gives more than `user`. `browserClient<Database>(…)` and
  `browserClient<Database, LayoutServerData>(…)` mean what they meant.
- README: a schema of its own under shared projects, and that `protect` is not asked when the browser changes page
  without a server load (a `+layout.server.ts` in the group that calls `requireUser()` is).

### Not changed

- The lock. Its functions are in `public` and are called there, with the package's own client, whatever the app's
  schema is. The migration is the same file.

### Fixed

- Tests of this repo that depended on the speed of the machine: under a fake clock, the time real cryptography took
  was counted as time waited for Supabase. The clock now moves only when a request waits for a timer.

### An app on 0.4.0

1. Install `#v0.5.0`. The migration has not changed.
2. Nothing must change in the code.
3. An app with its tables in a schema of its own: name it on the hook (`schema: 'shop'`), in `app.d.ts`
   (`AuthLocals<Database, 'shop'>`) and, with `browserClient: true`, in `+layout.ts`. Calls that named the schema
   themselves, `locals.supabase.schema('shop').from(…)`, go on working and can drop the `.schema('shop')`.
4. If the pages of a protected group have no load on the server, give the group a `+layout.server.ts` that calls
   `requireUser()` (README, step 1).

## 0.4.0

What the next app needs: it decides who gets a code with a list of its own, and reads who is signed in from its own
hook. One answer changes for such an app, and the log says less. Everything else is new and optional.

### Changed

- With a function as `newUsers`, `sendCode()` answers `{ ok: true }` after `answerAfter` when Supabase cannot be
  reached, and the server warns that no code was sent. Before, an address on the list was answered `tryAgain` at once
  and one outside it `{ ok: true }` later, so an outage told who is on the list. Only an address on the list is ever
  sent to Supabase, so `{ ok: true }` is the one answer both can get without a request more. With `'invited'` and
  `'all'` every address still gets `tryAgain`, and so does everyone when the list itself throws.
- What `newUsers`, `allow` and `allowNext` throw is no longer written in the log: the message can hold a database
  address or an email address. The log says which function failed and the name and the code of the error, when they
  are plain words: `[supabase-auth] newUsers failed: PostgresError ECONNREFUSED`. The lines
  `the access list failed: …` and `allowNext failed: <message>` are gone.
- `safeNext()` reads `loginPath` from the request, as it reads `allowNext`: the login page the app named on the hook
  is never returned to, without the app saying so twice. The option `loginPath` of `safeNext` still wins.

### Fixed

- A refusal after a correct code cannot hang. The sign-out that ends the session `verifyCode` has refused (by
  `newUsers` or `allow`) waits three seconds for Supabase, as `signOut()` does, and the cookies are removed either
  way. Before, it waited for as long as Supabase took.

### Added

- `authUnavailable()`: `true` while Supabase cannot say who the request is, which `optionalUser()` answers with null,
  as it does for a visitor. For a hook after `supabaseAuth()`, a load, an endpoint and a remote function.
  `optionalUser()` has not changed.
- README: a login page that starts over (a remote form keeps its answer until the page is loaded again), a correct
  code is used up when `allow` throws, the app's own text for the 503 in `+error.svelte` and `src/error.html`.
- The end-to-end tests of this repo remove the users they make.

### An app on 0.3.0

1. Install `#v0.4.0`. The migration has not changed.
2. Nothing must change in the code.
3. With a function as `newUsers`: the first form now answers `{ ok: true }` during an outage of Supabase Auth, where
   an address on the list got `tryAgain`. Watch the server's log for `no code was sent`.
4. If anything reads the log for `the access list failed` or the message of an error from `newUsers`, `allow` or
   `allowNext`: the lines are now `newUsers failed: <name> <code>`, `allow failed: …` and `allowNext failed: …`,
   without the message. An app that wants the message catches the error in its own function, logs it and throws it on.
5. With `loginPath` on the hook: `safeNext()` now refuses that page and takes `/login` as any other page. A
   `loginPath` passed to `safeNext` can be removed.
6. Where the app asks `optionalUser()` in a hook, a load or an endpoint and acts on null (clears something, answers
   401, sends the visitor somewhere), ask `authUnavailable()` first.
7. Look at the login page: let the text for `tryAgain` on the code step offer a new code, and decide whether the page
   should start over when a visitor comes back to it (README, step 3).

## 0.3.0

What the next app needs: it is stricter than the package was on four points. Everything new is optional, except two
changes an app meets without asking: the form that sends a code takes at least 1.5 seconds to answer, and a token
granted to an OAuth client is nobody.

### Changed

- `sendCode()` answers `{ ok: true }` no sooner than 1500 ms after the form came in, with `newUsers: 'invited'` or a
  list. An address that got no code was answered at once and one that got an email later, so the time told who has an
  account. Every way to `{ ok: true }` now takes the same time, also in dev, where the code is written in the log.
  `answerAfter` changes the time. With `newUsers: 'all'` nothing is held back, and the other answers (`invalidEmail`,
  `locked`, `tryAgain`) come as before.
- A token Supabase granted to an OAuth client (the claim `client_id`, or a method named `oauth_provider/…`) is never a
  sign-in: `locals.auth` is null and every guard sees nobody, also with `allowSignInWith: 'any'` or with the method
  named in the list. Before, only the default of `allowSignInWith` kept such a token out.

### Added

- `verifyCode({ allow })`: `({ userId, email }) => boolean | Promise<boolean>`, asked after a correct code with the
  user of the token Supabase answered with, for an access list keyed on the user id. Anything but `true` ends the
  session, removes the cookies, sets no hint and answers `notAllowed`; if it throws, the same and `tryAgain`. The
  attempts of the address are cleared either way.
- `supabaseAuth({ allowNext })`: `(path) => boolean`, which paths a `next` may lead to. `verifyCode`, `safeNext`,
  `protect` and `requireUser()` follow it. It is asked about a path `safeNext` takes already, as the site routes it,
  so it can only refuse more.
- `sendCode({ answerAfter })`: the least time before `{ ok: true }` is answered, in milliseconds.
- The types `AllowNext` and `SignedIn`.
- README: the two error pages an app needs (`src/error.html` for the 503 of `protect`), where the app's own hooks
  stand and what they do not see, `otp` as the method of a code by SMS too, OAuth client tokens.

### An app on 0.2.0

1. Install `#v0.3.0`. The migration has not changed.
2. Nothing must change in the code. Check that the login page shows that it is working while the first form waits:
   it now takes 1.5 seconds. Tests that send a code get slower by that; `sendCode({ answerAfter: 0 })` in a test
   build takes the wait away.
3. `safeNext()` now reads `allowNext` from the request. An app that sets `allowNext` calls it where SvelteKit knows
   the request; an app that does not, sees no change.
4. Give the app a `src/error.html` of its own if it has none: the 503 of `protect` is shown with it, and SvelteKit's
   default is a bare page.

## 0.2.0

What the first app that runs the package taught us.

### Breaking: sessions started with a password are now refused

By default only a session that proves the mailbox counts: one started with a one-time code or a link Supabase sent to
the address (`amr`: `otp`, `magiclink`, `email/signup`, `invite`, `recovery`, `email_change`). `protect`,
`requireUser()`, `optionalUser()` and `authed()` treat every other session as nobody: **password**, OAuth, SSO and the
rest, also after a token refresh. Such a visitor reaches the login page and can sign in with a code.

- An app that signs users in another way says so: `supabaseAuth({ allowSignInWith: ['password', 'oauth'] })`, or
  `'any'` for the behaviour of 0.1.0.
- `locals.auth` still tells what the token says, with `signedInWith`. Ask `requireUser()` or `optionalUser()` whether
  someone is signed in, also on the login page.
- `locals.supabase` carries the session either way: row level security must not rest on the email address alone.
- `allowAnonymous` works as before.

### Changed

- An outage is not a sign-out. When a token must be refreshed and Supabase cannot be reached, or answers 5xx or 429,
  the cookies and the hint cookie stay, and `protect` and `requireUser()` answer 503 (pages and remote calls) where
  they sent the visitor to the login page. `optionalUser()` gives null. A request waits about a second for the refresh,
  not half a minute. A refresh token Supabase refuses is still a sign-out.
- `sendCode()` logs a warning with Supabase's error code (never the address) when no code was sent. With
  `newUsers: 'all'` it answers `tryAgain` when the whole project has reached its email limit. Every other case answers
  as before.
- The load of `/layout-server` takes the event and depends on `supabase:auth`, so `invalidate('supabase:auth')`
  updates `data.user`. Exported directly it needs no change; an app that calls it passes the event.

### Fixed

- The lock replaces the code of a user who has not confirmed the address. With email confirmation on, a new user's
  code is the one of the confirmation email, which was left working at Supabase's own endpoint. In dev the logged code
  now signs such a user in.
- `browserClient()` exported directly as `load` gives `data.user` and `data.supabase` their types in pages. Its second
  type parameter names the data of the server load when that gives more than `user`.
- The cookies keep `Secure` (and the other attributes) when the client in the browser refreshes the token.

### Added

- `signInWithPassword` in `/testing`, to show that such a session is refused.
- README: endpoints, the login page of a signed-in visitor, `onAuthStateChange`, both email templates, custom SMTP.

### An app on 0.1.0

1. Install `#v0.2.0`. The migration has not changed.
2. If anyone signs in with something else than a code or a link by email, set `allowSignInWith`.
3. Show `{{ .Token }}` in the confirm sign-up email template as well as the magic link one.
4. Where the app asked `locals.auth` whether someone is signed in, ask `optionalUser()` or `requireUser()`.
5. Check that no row level security policy rests on the email address alone.
6. Expect 503 from `protect` and `requireUser()` during an outage of Supabase.

## 0.1.0

First version: sign-in with a one-time code by email for SvelteKit 3 apps on Supabase.

- `supabaseAuth()`: the hook that sets `locals.supabase` and `locals.auth`, from the verified claims of the token.
- `protect()`, `requireUser()`, `optionalUser()` and `authed()`: sign-in before data, for pages and for remote functions.
- `sendCode()` and `verifyCode()`: the two forms of a login page, with a lock after five wrong codes.
- `signOut()`, `safeNext()`, `isSignedInHint()`.
- `@mrhaugen/supabase-auth/layout-server` and `@mrhaugen/supabase-auth/layout`: ready loads for the root layout.
- `@mrhaugen/supabase-auth/testing`: sign in with Playwright against a local Supabase stack.
- `supabase/migrations/20261228000000_mrhaugen_auth.sql`: the table and functions of the lock.
