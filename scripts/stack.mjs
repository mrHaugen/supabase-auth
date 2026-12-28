// Starts or stops the local Supabase stack of this repo (no Docker).
//
//   pnpm stack:start    pnpm stack:stop
//
// The CLI prints the stack's keys on stdout; that output is dropped here.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { cliEnv, root, stackRunning } from './stack-env.mjs';

const run = (args, stdout = 'ignore') =>
	spawnSync('supabase', args, {
		cwd: root,
		env: cliEnv(),
		encoding: 'utf8',
		// Progress comes on stderr and holds no secrets.
		stdio: ['ignore', stdout, 'inherit']
	});

/** The key the local Auth signs tokens with. Made once; it never leaves this machine. */
function ensureSigningKey() {
	const file = `${root}supabase/signing_keys.json`;
	if (existsSync(file)) return;
	// The CLI wants the file config.toml names to exist before it adds a key to it.
	writeFileSync(file, '[]\n', { mode: 0o600 });
	const made = run(['gen', 'signing-key', '--algorithm', 'ES256', '--append']);
	if (made.status !== 0) process.exit(made.status ?? 1);
}

const command = process.argv[2];
if (command === 'start') {
	ensureSigningKey();
	if (!stackRunning()) {
		const started = run(['start', '--runtime', 'native', '--eager']);
		if (started.status !== 0) process.exit(started.status ?? 1);
	}
	console.log('The local Supabase stack is running.');
} else if (command === 'stop') {
	const stopped = run(['stack', 'stop']);
	process.exit(stopped.status ?? 0);
} else {
	console.error('Usage: node scripts/stack.mjs start|stop');
	process.exit(1);
}
