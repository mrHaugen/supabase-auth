// Builds dist/ from src/ with tsc. dist/ is committed: apps install the
// package straight from GitHub, and pnpm does not run a build for that.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });
execFileSync('pnpm', ['exec', 'tsc', '--project', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' });
