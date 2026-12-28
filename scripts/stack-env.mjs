// The addresses and keys of the running local Supabase stack, for the tests.
// They are read from the CLI and handed on through the process environment;
// they are never printed and never written to a file.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

/** The environment the Supabase CLI runs in: the experimental stack, and no access to hosted projects. */
export function cliEnv() {
	const env = { ...process.env, SUPABASE_EXPERIMENTAL_STACK: '1' };
	delete env.SUPABASE_ACCESS_TOKEN;
	return env;
}

function status() {
	try {
		const out = execFileSync('supabase', ['stack', 'status', '--output-format', 'json'], {
			cwd: root,
			env: cliEnv(),
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		});
		return JSON.parse(out);
	} catch {
		return null;
	}
}

export function stackRunning() {
	const answer = status();
	return answer?.lifecycle === 'running' && Boolean(answer.env?.API_URL);
}

/** @returns {{ API_URL: string, PUBLISHABLE_KEY: string, SECRET_KEY: string, DB_URL: string, MAILPIT_URL?: string }} */
export function readStackEnv() {
	const env = status()?.env;
	if (!env?.API_URL || !env.PUBLISHABLE_KEY || !env.SECRET_KEY || !env.DB_URL) {
		throw new Error('The local Supabase stack is not running. Start it with: pnpm stack:start');
	}
	if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(env.API_URL)) {
		throw new Error('The stack is not a local one; the tests only run against a local stack.');
	}
	return env;
}
