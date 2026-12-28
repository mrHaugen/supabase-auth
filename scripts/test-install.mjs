// Proves that an app can install the package from git: a clean copy of the
// test app, outside this repo, installs it from this repo's git (as
// `github:mrHaugen/supabase-auth#<ref>` would), with pnpm's defaults, no token
// and no approval of build scripts. Then the app is built and served, and run
// under `vite dev`.
//
//   pnpm test:install [ref]     the ref is a tag or a commit; default HEAD
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './stack-env.mjs';

const ref = process.argv[2] ?? 'HEAD';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
// A tag is installed by its name, as an app would; anything else by its commit.
const isTag = git('tag', '--list', ref) === ref;
const spec = `git+file://${root.replace(/\/$/, '')}#${isTag ? ref : git('rev-parse', ref)}`;

if (git('status', '--porcelain', '--', 'src', 'dist', 'package.json') !== '') {
	console.warn('warning: src, dist or package.json have changes that are not committed, and are not installed.');
}

// No token of any kind reaches the install.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/TOKEN|SECRET|_KEY|_AUTH/i.test(name)));
Object.assign(env, {
	// The pages that are asked for never call Supabase.
	PUBLIC_SUPABASE_URL: 'http://127.0.0.1:9',
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_placeholder',
	SUPABASE_SECRET_KEY: 'sb_secret_placeholder'
});

const app = mkdtempSync(join(tmpdir(), 'supabase-auth-install-'));
const run = (command, args) => execFileSync(command, args, { cwd: app, env, stdio: ['ignore', 'ignore', 'inherit'] });
const ok = (message) => console.log(`ok  ${message}`);

async function serves(command, args, port) {
	const server = spawn(command, args, {
		cwd: app,
		detached: true,
		stdio: 'ignore',
		env: { ...env, PORT: String(port), ORIGIN: `http://localhost:${port}` }
	});
	try {
		let login;
		for (let tries = 0; tries < 120 && login?.status !== 200; tries += 1) {
			await new Promise((resolve) => setTimeout(resolve, 500));
			login = await fetch(`http://localhost:${port}/login`).catch(() => undefined);
		}
		if (login?.status !== 200 || !(await login.text()).includes('Send code')) {
			throw new Error('The login page was not served.');
		}
		// The hook and `protect` of the installed package ran.
		const guarded = await fetch(`http://localhost:${port}/app`, { redirect: 'manual' });
		if (guarded.status !== 303 || !guarded.headers.get('location')?.startsWith('/login?next=')) {
			throw new Error(`A page in (app) answered ${guarded.status}, not a redirect to login.`);
		}
	} finally {
		process.kill(-server.pid, 'SIGTERM');
	}
}

try {
	cpSync(join(root, 'test-app'), app, {
		recursive: true,
		filter: (source) => !/\/(node_modules|\.svelte-kit|build|\.logs)$/.test(source)
	});
	const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
	manifest.dependencies['@mrhaugen/supabase-auth'] = spec;
	manifest.packageManager = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).packageManager;
	writeFileSync(join(app, 'package.json'), `${JSON.stringify(manifest, null, '\t')}\n`);
	console.log(`A clean app in ${app}\ninstalls ${spec}`);

	run('pnpm', ['install']);
	const installed = JSON.parse(readFileSync(join(app, 'node_modules/@mrhaugen/supabase-auth/package.json'), 'utf8'));
	readFileSync(join(app, 'node_modules/@mrhaugen/supabase-auth/dist/index.js'));
	readFileSync(join(app, 'node_modules/@mrhaugen/supabase-auth/supabase/migrations/20261228000000_mrhaugen_auth.sql'));
	ok(`pnpm install, with pnpm's defaults: ${installed.name} ${installed.version}, built files and migration included`);

	run('pnpm', ['exec', 'svelte-kit', 'sync']);
	run('pnpm', ['exec', 'svelte-check', '--tsconfig', './tsconfig.json']);
	ok('svelte-check: the types of the installed package fit the app');

	run('pnpm', ['exec', 'vite', 'build']);
	ok('vite build');
	await serves('node', ['build'], 4176);
	ok('the built app serves the login page and guards (app)');

	await serves('pnpm', ['exec', 'vite', 'dev', '--port', '4177', '--strictPort'], 4177);
	ok('vite dev serves the login page and guards (app)');
} finally {
	rmSync(app, { recursive: true, force: true });
}
