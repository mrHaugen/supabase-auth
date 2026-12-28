// The test app under `vite dev`, against the local Supabase stack: proves
// that Vite handles the package in dev (it imports `$app/server`), and that
// the code is logged there, with the address, so a developer can sign in.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { readStackEnv, root } from './stack-env.mjs';

const PORT = 4175;
const base = `http://localhost:${PORT}`;
const stack = readStackEnv();
const email = `dev-${randomUUID().slice(0, 13)}@example.com`;

function check(condition, message) {
	if (!condition) throw new Error(message);
	console.log(`ok  ${message}`);
}

const cookies = new Map();
async function call(path, init = {}) {
	const response = await fetch(base + path, {
		redirect: 'manual',
		...init,
		headers: {
			accept: 'text/html',
			cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
			...init.headers
		}
	});
	const set = response.headers.getSetCookie();
	for (const cookie of set) {
		const [pair] = cookie.split(';');
		const at = pair.indexOf('=');
		if (pair.slice(at + 1)) cookies.set(pair.slice(0, at), pair.slice(at + 1));
		else cookies.delete(pair.slice(0, at));
	}
	return { status: response.status, location: response.headers.get('location'), set, text: await response.text() };
}

const actions = (html) =>
	[...html.slice(html.indexOf('<main')).matchAll(/<form[^>]*\saction="([^"]*)"/g)].map((match) =>
		match[1].replaceAll('&amp;', '&')
	);

function post(action, fields) {
	const id = new URLSearchParams(action.slice(1)).get('/remote');
	const body = new URLSearchParams(Object.entries(fields).map(([name, value]) => [`${name}/${id}`, value]));
	return call(`/login${action}`, { method: 'POST', body, headers: { origin: base } });
}

const admin = createClient(stack.API_URL, stack.SECRET_KEY, {
	auth: { persistSession: false, autoRefreshToken: false }
});
const made = await admin.auth.admin.createUser({ email, email_confirm: true });
if (made.error) throw made.error;

const server = spawn('pnpm', ['exec', 'vite', 'dev', '--port', String(PORT), '--strictPort'], {
	cwd: join(root, 'test-app'),
	detached: true,
	stdio: ['ignore', 'pipe', 'pipe'],
	env: {
		...process.env,
		PUBLIC_SUPABASE_URL: stack.API_URL,
		PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.PUBLISHABLE_KEY,
		SUPABASE_SECRET_KEY: stack.SECRET_KEY,
		PUBLIC_BROWSER_CLIENT: 'false',
		NEW_USERS: 'invited'
	}
});
let log = '';
server.stdout.on('data', (chunk) => (log += chunk));
server.stderr.on('data', (chunk) => (log += chunk));

try {
	let page;
	for (let tries = 0; tries < 120 && page?.status !== 200; tries += 1) {
		await new Promise((resolve) => setTimeout(resolve, 500));
		page = await call('/login').catch(() => undefined);
	}
	check(page?.status === 200, 'the login page is served by vite dev');

	const [sendAction] = actions(page.text);
	const sent = await post(sendAction, { email });
	check(sent.status === 200 && sent.text.includes('data-testid="sent"'), 'a code was asked for');

	const line = new RegExp(`^\\[dev\\] one-time code for ${email.replaceAll('.', '\\.')}: (\\d{6})$`, 'm');
	const code = line.exec(log)?.[1];
	check(Boolean(code), 'the dev server logged the code and the address on one line');

	const checkAction = actions(sent.text).find((action) => action !== sendAction);
	const signedIn = await post(checkAction, { email, code });
	check(signedIn.status === 303 && signedIn.location === '/app', 'the logged code signs in');
	const session = signedIn.set.filter((cookie) => cookie.startsWith('sb-'));
	check(
		session.length > 0 && session.every((cookie) => /; HttpOnly/i.test(cookie) && !/; Secure/i.test(cookie)),
		'in dev the session cookie is httpOnly and not `secure`, so it works on http://localhost'
	);

	const app = await call('/app');
	check(app.status === 200 && app.text.includes(email), 'the page in (app) shows the signed-in user');
} catch (error) {
	console.error(log.replaceAll(/\d{6}/g, '······').slice(-3000));
	throw error;
} finally {
	process.kill(-server.pid, 'SIGTERM');
}
