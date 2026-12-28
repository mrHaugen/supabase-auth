// The end-to-end tests once more with email confirmation off. config.toml has
// it on, as hosted projects do by default; a project can turn it off, and
// then a new user gets the magic link email instead of the confirmation one.
//
//   pnpm test:e2e:confirm-off
//
// The stack of this repo is started again with the setting off, and put back
// as it was afterwards.
import { spawnSync } from 'node:child_process';
import { readStackEnv, root, stackRunning } from './stack-env.mjs';

const run = (command, args, env = process.env) =>
	spawnSync(command, args, { cwd: root, env, stdio: 'inherit' }).status ?? 1;
const stack = (command, env) => run('node', ['scripts/stack.mjs', command], env);

const wasRunning = stackRunning();
let status = 1;
try {
	if (wasRunning && stack('stop') !== 0) throw new Error('The stack did not stop.');
	// The CLI reads this in place of `enable_confirmations` in config.toml.
	if (stack('start', { ...process.env, SUPABASE_AUTH_EMAIL_ENABLE_CONFIRMATIONS: 'false' }) !== 0) {
		throw new Error('The stack did not start.');
	}
	const { API_URL, PUBLISHABLE_KEY } = readStackEnv();
	const settings = await (await fetch(`${API_URL}/auth/v1/settings`, { headers: { apikey: PUBLISHABLE_KEY } })).json();
	if (settings.mailer_autoconfirm !== true) throw new Error('Email confirmation is still on in the stack.');
	console.log('Email confirmation is off.');
	status = run('pnpm', ['test:e2e', ...process.argv.slice(2)]);
} finally {
	stack('stop');
	if (wasRunning) stack('start');
}
process.exit(status);
