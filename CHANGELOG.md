# Changelog

## 0.1.0

First version: sign-in with a one-time code by email for SvelteKit 3 apps on Supabase.

- `supabaseAuth()`: the hook that sets `locals.supabase` and `locals.auth`, from the verified claims of the token.
- `protect()`, `requireUser()`, `optionalUser()` and `authed()`: sign-in before data, for pages and for remote functions.
- `sendCode()` and `verifyCode()`: the two forms of a login page, with a lock after five wrong codes.
- `signOut()`, `safeNext()`, `isSignedInHint()`.
- `@mrhaugen/supabase-auth/layout-server` and `@mrhaugen/supabase-auth/layout`: ready loads for the root layout.
- `@mrhaugen/supabase-auth/testing`: sign in with Playwright against a local Supabase stack.
- `supabase/migrations/20261228000000_mrhaugen_auth.sql`: the table and functions of the lock.
