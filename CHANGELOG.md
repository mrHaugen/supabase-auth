# Changelog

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
