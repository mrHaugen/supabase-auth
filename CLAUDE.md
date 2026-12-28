# @mrhaugen/supabase-auth

Sign-in with Supabase for SvelteKit 3 apps. This repo is public: nothing from a product may end up in it (no product or
customer names, domains, project refs, texts or internal comments).

- `src/` is the package, `dist/` is `src` built and committed (apps install from git, with no build step).
  **Run `pnpm build` and commit `dist/` with every change to `src/`.**
- `src/secret.ts` is the only module that may touch the secret key (`tests/unit/secret-key.guard.test.ts` guards it).
- `supabase/migrations/` holds the one migration apps copy in. It must stay safe to apply twice.
- `test-app/` is a minimal app the end-to-end tests run against, built.

## Commands

Node 26, pnpm 12. One heavy process at a time.

| Command                     | What it does                                                              | Needs the stack |
| --------------------------- | ------------------------------------------------------------------------- | --------------- |
| `pnpm build`                | `src` → `dist`                                                            | no              |
| `pnpm test:unit`            | Vitest, against a fake Supabase                                           | no              |
| `pnpm check`                | `tsc` and `svelte-check` of the test app                                  | no (stop it)    |
| `pnpm lint`                 | Prettier and ESLint                                                       | no (stop it)    |
| `pnpm stack:start`          | local Supabase without Docker (`pnpm stack:stop` when done)               |                 |
| `pnpm test:db`              | applies the migration twice, then pgTAP                                   | yes             |
| `pnpm test:e2e`             | builds the package and the test app, then Playwright                      | yes             |
| `pnpm test:e2e:confirm-off` | the same with email confirmation off; restarts the stack before and after | yes             |
| `pnpm test:dev`             | the test app under `vite dev`: signs in with the code the server logs     | yes             |
| `pnpm test:install`         | installs the package from this repo's git into a clean app and builds it  | no              |

The stack's keys are read from the CLI by `scripts/stack-env.mjs` and passed through the process environment. Never
print them and never write them to a file. Never link this repo to a hosted Supabase project.
