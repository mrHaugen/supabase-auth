// Tests the sign-in lock in the local database: applies the migration file
// twice more (it must be safe to apply when its objects exist), then runs
// the pgTAP tests in supabase/tests.
//
//   pnpm test:db      (needs `pnpm stack:start`)
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { cliEnv, readStackEnv, root } from './stack-env.mjs';

const db = new URL(readStackEnv().DB_URL);
if (!['127.0.0.1', 'localhost'].includes(db.hostname)) {
	throw new Error('The database is not a local one.');
}
const pg = {
	...process.env,
	PGHOST: db.hostname,
	PGPORT: db.port,
	PGUSER: decodeURIComponent(db.username),
	PGPASSWORD: decodeURIComponent(db.password),
	PGDATABASE: db.pathname.slice(1)
};

const migrations = `${root}supabase/migrations/`;
for (const file of readdirSync(migrations).filter((name) => name.endsWith('.sql'))) {
	for (const round of [1, 2]) {
		const applied = spawnSync('psql', ['--quiet', '-v', 'ON_ERROR_STOP=1', '-f', migrations + file], {
			env: pg,
			encoding: 'utf8'
		});
		if (applied.status !== 0) {
			console.error(`Applying ${file} again (round ${round}) failed:\n${applied.stderr}`);
			process.exit(1);
		}
	}
	console.log(`${file}: applied twice more without error`);
}

const tested = spawnSync('supabase', ['test', 'db'], { cwd: root, env: cliEnv(), stdio: 'inherit' });
process.exit(tested.status ?? 1);
