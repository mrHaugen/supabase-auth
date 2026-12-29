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

## Models

A queue job sets the model and effort of the main session in its first lines: `<!-- model: opus -->` and `<!-- effort: medium -->`. Without them the queue runs Opus at high. Whoever writes a job (Claude in a chat, a Claude Code session or a developer) chooses from this table. The aim is high quality without wasting tokens: choose by what the job is, not by how important the product is.

| The job                                                                                                                                                                                              | model  | effort                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| Small, well-described changes: text, docs, config and dependency lines, clean-up                                                                                                                     | sonnet | low for a line or two, medium otherwise                                 |
| Building from a finished description: screens, endpoints, fixes, upgrades, migrations from an approved design                                                                                        | opus   | medium when small and fully specified, high otherwise                   |
| Designing schema, RLS, grants, auth or security; work where the right answer is not obvious, such as an algorithm; debugging where the cause is not known; an independent review of code or security | fable  | medium; high only for an unusually deep job, such as a new access model |

Haiku is not used for code or for searching the code.

The session that runs the job:

- Does the job itself. A job is one chain where each step builds on the last; splitting it costs more than it saves.
- Never delegates the design of RLS, access, security or anything that touches money. It may hand an agent the implementation of a design that is already approved.
- Gives an agent only a bounded task: the exact files, the exact change and how to check it, and reads the agent's diff before anything is committed. A change of a handful of lines it makes itself. The agents are in `.claude/agents/` and run on Sonnet at high effort unless their file says otherwise; `Explore` (Sonnet) searches many files and sends back only the answer.
- Runs one agent at a time, in the foreground, and none while a heavy run is going.
- Stops a part that is harder than the job's model is meant for (a Sonnet job that meets RLS, say) and writes it as a `QUESTION FOR DEVELOPER:` line instead of going on. A rerun of that part on a stronger model costs less than running everything on it.
- Keeps the context small: reads large files in parts, and only the sections of documents the job needs.
- Ends the report with one line saying which model did which part.
