// What the end-to-end tests share: the local stack, users made for the test,
// and the login form driven as a browser without JavaScript would (a plain
// POST), which is also how a script on the internet would call it.
import { expect, test as base, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { combineChunks, createChunks } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';
import { readStackEnv } from '../../scripts/stack-env.mjs';
import { oneTimeCode, signIn, signInAnonymously, signInWithPassword, type TestStack } from '../../src/testing.ts';

export type AppOptions = {
	/** Whether the app under test runs with `browserClient: true`. */
	browserClient: boolean;
	/** The app's `newUsers`: only invited users, or its own list (everyone but `refused…`). */
	newUsers: 'invited' | 'list';
	/** The schema the app keeps its tables in: what it passes as `schema` to `supabaseAuth()`. */
	schema: string;
	/** The file the app's server writes its output to. */
	serverLog: string;
	/** Where the app reaches Supabase, when that is not the stack itself (see `outage.spec.ts`). */
	supabaseUrl: string;
};

const env = readStackEnv();
export const stack: TestStack = {
	supabaseUrl: env.API_URL,
	publishableKey: env.PUBLISHABLE_KEY,
	secretKey: env.SECRET_KEY
};

const admin = createClient(stack.supabaseUrl, stack.secretKey, {
	auth: { persistSession: false, autoRefreshToken: false }
});

/** A Supabase client as anyone on the internet has: the publishable key and no session. */
export const visitor = () =>
	createClient(stack.supabaseUrl, stack.publishableKey, {
		auth: { persistSession: false, autoRefreshToken: false }
	});

// What the running test has made, so it can be removed again: every address
// of a test comes from `newAddress`, and an anonymous user has none.
const madeAddresses = new Set<string>();
const madeUserIds = new Set<string>();

/** An address nobody has used before. A user it gets is removed after the test. */
export function newAddress(name = 'user'): string {
	const email = `${name}-${randomUUID().slice(0, 13)}@example.com`;
	madeAddresses.add(email);
	return email;
}

/** Removes the users the test made, however they came to be: by the test, by the app or by Supabase. */
async function removeMadeUsers(): Promise<void> {
	if (madeAddresses.size + madeUserIds.size === 0) return;
	const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
	if (error) throw error;
	for (const user of data.users) {
		if (!madeUserIds.has(user.id) && !(user.email && madeAddresses.has(user.email))) continue;
		const removed = await admin.auth.admin.deleteUser(user.id);
		if (removed.error) throw new Error(`Could not remove a user the test made: ${removed.error.message}`);
	}
	madeAddresses.clear();
	madeUserIds.clear();
}

/** A user that exists in the Supabase project, as if invited (or made by another app that shares it). */
export async function newUser(name = 'user'): Promise<string> {
	const email = newAddress(name);
	const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
	if (error) throw new Error(`Could not make ${email}: ${error.message}`);
	return email;
}

/** A user with a password, as another app that shares the Supabase project could have made. */
export async function newUserWithPassword(name = 'password'): Promise<{ email: string; password: string }> {
	const email = newAddress(name);
	const password = `Pw1!${randomUUID()}`;
	const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
	if (error) throw new Error(`Could not make ${email}: ${error.message}`);
	return { email, password };
}

/** Whether a new user must confirm the address (`enable_confirmations`), as hosted projects have it. */
export async function confirmationIsOn(): Promise<boolean> {
	const response = await fetch(`${stack.supabaseUrl}/auth/v1/settings`, { headers: { apikey: stack.publishableKey } });
	const settings = (await response.json()) as { mailer_autoconfirm?: boolean };
	if (typeof settings.mailer_autoconfirm !== 'boolean') throw new Error('Auth did not tell its settings.');
	return !settings.mailer_autoconfirm;
}

async function findUser(email: string) {
	const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
	if (error) throw error;
	if (data.users.length === 1000) throw new Error('Too many users in the local stack to look through.');
	return data.users.find((user) => user.email === email) ?? null;
}

export const userExists = async (email: string) => (await findUser(email)) !== null;

/** Whether the user has confirmed the address. */
export async function hasConfirmed(email: string): Promise<boolean> {
	const user = await findUser(email);
	if (!user) throw new Error(`No user for ${email}.`);
	return Boolean(user.email_confirmed_at);
}

export const test = base.extend<
	AppOptions & {
		/** Signs the address in without the login page; gives the session. */
		signedIn: (email: string) => ReturnType<typeof signIn>;
		anonymous: () => ReturnType<typeof signInAnonymously>;
		/** Gives the browser a session started with the user's password. */
		signedInWithPassword: (user: { email: string; password: string }) => ReturnType<typeof signInWithPassword>;
		/** Runs for every test: the users it made are removed when it is over. */
		cleanUp: void;
	}
>({
	cleanUp: [
		// eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a fixture needs from this pattern
		async ({}, use) => {
			await use();
			await removeMadeUsers();
		},
		{ auto: true }
	],
	browserClient: [false, { option: true }],
	newUsers: ['invited', { option: true }],
	schema: ['public', { option: true }],
	serverLog: ['', { option: true }],
	supabaseUrl: [stack.supabaseUrl, { option: true }],
	// The cookies are named after the address the app knows Supabase by.
	signedIn: async ({ context, baseURL, browserClient, supabaseUrl }, use) => {
		await use((email) => signIn(context, { ...stack, supabaseUrl, baseURL: baseURL!, browserClient, email }));
	},
	anonymous: async ({ context, baseURL, browserClient, supabaseUrl }, use) => {
		await use(async () => {
			const session = await signInAnonymously(context, { ...stack, supabaseUrl, baseURL: baseURL!, browserClient });
			madeUserIds.add(session.user.id);
			return session;
		});
	},
	signedInWithPassword: async ({ context, baseURL, browserClient, supabaseUrl }, use) => {
		await use((user) =>
			signInWithPassword(context, { ...stack, supabaseUrl, baseURL: baseURL!, browserClient, ...user })
		);
	}
});

export { expect, oneTimeCode };

/** The code the address would have got by email. It replaces the one the app asked Supabase to send. */
export const codeFor = (email: string) => oneTimeCode(stack, email);

// The email Supabase sent, read from the local stack's mailbox.

type Mail = { ID: string; Created: string };

/**
 * The code in the `nth` email Supabase sent to the address (1 is the first),
 * waited for. The local stack sends Supabase's standard emails, which hold a
 * link and no code: the link carries a hash of the address and the code, and
 * the code is found by trying all of them. (A hosted project is given
 * templates that show the code, as the README says.)
 */
export async function mailedCode(email: string, nth = 1): Promise<string> {
	if (!env.MAILPIT_URL) throw new Error('The local stack names no mailbox.');
	const api = `${env.MAILPIT_URL}/api/v1`;
	let mails: Mail[] = [];
	for (let tries = 0; tries < 50 && mails.length < nth; tries += 1) {
		if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 200));
		const found = await fetch(`${api}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
		mails = ((await found.json()) as { messages: Mail[] }).messages;
	}
	if (mails.length < nth) throw new Error(`Email number ${nth} to ${email} did not arrive.`);
	mails.sort((a, b) => a.Created.localeCompare(b.Created));
	const mail = (await (await fetch(`${api}/message/${mails[nth - 1]!.ID}`)).json()) as { HTML: string; Text: string };
	const hash = /[?&]token=([0-9a-f]{56})\b/.exec(`${mail.HTML} ${mail.Text}`.replaceAll('&amp;', '&'))?.[1];
	if (!hash) throw new Error(`The email to ${email} holds no link with a token.`);
	for (let number = 0; number < 1_000_000; number += 1) {
		const code = String(number).padStart(6, '0');
		if (createHash('sha224').update(email).update(code).digest('hex') === hash) return code;
	}
	throw new Error(`No six-digit code fits the link in the email to ${email}.`);
}

/** A six-digit code that is not `code`. */
export function wrongCodeFor(code: string): string {
	return code === '000000' ? '111111' : '000000';
}

// The login page, as a person uses it.

const loginPage = (next?: string) => (next === undefined ? '/login' : `/login?next=${encodeURIComponent(next)}`);

/** Fills in the address on the login page the browser is on. */
export async function askForCode(page: Page, email: string): Promise<void> {
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Send code' }).click();
	await expect(page.getByTestId('sent')).toContainText(email);
}

export async function typeCode(page: Page, code: string): Promise<void> {
	await page.getByLabel('Code').fill(code);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Opens the login page and signs in with a code. */
export async function signInOnPage(page: Page, email: string, next?: string): Promise<void> {
	await page.goto(loginPage(next));
	await askForCode(page, email);
	await typeCode(page, await codeFor(email));
}

// The login page, as plain HTTP.

export type Answer = {
	status: number;
	/** Where a redirect goes, or null. */
	location: string | null;
	/** The word in the page's error line: `wrongCode`, `locked 15`, … or null. */
	error: string | null;
	/** Whether the page says a code was sent. */
	sent: boolean;
	setCookies: string[];
	html: string;
};

const unescape = (value: string) => value.replaceAll('&amp;', '&');

/** The `action` of each form in a page, in order; with `within: 'main'`, not the forms of the layout's header. */
export function formActions(html: string, within: 'page' | 'main' = 'page'): string[] {
	if (within === 'main') html = html.slice(html.indexOf('<main'));
	return [...html.matchAll(/<form[^>]*\saction="([^"]*)"/g)].map((match) => unescape(match[1]!));
}

async function answerOf(response: Awaited<ReturnType<APIRequestContext['post']>>): Promise<Answer> {
	const html = (await response.text()).replaceAll('<!---->', '');
	return {
		status: response.status(),
		location: response.headers()['location'] ?? null,
		error: /data-testid="error"[^>]*>\s*([^<]*?)\s*</.exec(html)?.[1] ?? null,
		sent: html.includes('data-testid="sent"'),
		setCookies: response
			.headersArray()
			.filter((header) => header.name.toLowerCase() === 'set-cookie')
			.map((header) => header.value),
		html
	};
}

/** Posts a form the way a browser without JavaScript does. Redirects are not followed. */
export async function post(
	request: APIRequestContext,
	baseURL: string,
	path: string,
	form: Record<string, string>
): Promise<Answer> {
	// SvelteKit names a field `<field>/<the form's id>`, the id being what the action names.
	const id = new URL(path, baseURL).searchParams.get('/remote');
	const fields = Object.fromEntries(Object.entries(form).map(([name, value]) => [`${name}/${id}`, value]));
	const headers = { origin: baseURL, accept: 'text/html,application/xhtml+xml' };
	return answerOf(await request.post(path, { form: fields, headers, maxRedirects: 0 }));
}

/** The login page's two forms as plain HTTP: `send(email)` and `check(email, code)`. */
export async function loginForms(request: APIRequestContext, baseURL: string, next?: string) {
	const first = await request.get(loginPage(next));
	const [sendAction] = formActions(await first.text(), 'main');
	if (!sendAction) throw new Error('The login page has no form.');
	let checkAction: string | undefined;

	const send = async (email: string) => {
		const answer = await post(request, baseURL, `/login${sendAction}`, { email });
		checkAction ??= formActions(answer.html, 'main').find((action) => action !== sendAction);
		return answer;
	};
	const check = async (email: string, code: string) => {
		if (!checkAction) throw new Error('Ask for a code first: the form for the code comes after it.');
		return post(request, baseURL, `/login${checkAction}`, { email, code });
	};
	return { send, check };
}

// The session cookies of a browser context.

const isSession = (name: string) => name.startsWith('sb-');

export async function sessionCookies(context: BrowserContext) {
	return (await context.cookies()).filter((cookie) => isSession(cookie.name));
}

type StoredSession = { access_token: string; refresh_token: string; expires_at: number; user: { email: string } };

async function readSession(context: BrowserContext) {
	const cookies = await sessionCookies(context);
	const key = cookies[0]?.name.replace(/\.\d+$/, '');
	if (!key) throw new Error('No session cookie to read.');
	const stored = await combineChunks(key, (name) => cookies.find((cookie) => cookie.name === name)?.value);
	if (!stored?.startsWith('base64-')) throw new Error('The session cookie is not in the form expected.');
	const session = JSON.parse(Buffer.from(stored.slice(7), 'base64url').toString('utf8')) as StoredSession;
	return { cookies, key, session };
}

/** The session a browser context holds in its cookies. */
export const storedSession = async (context: BrowserContext) => (await readSession(context)).session;

/** How the token says its session was signed in: the methods of its `amr` claim. */
export const signInMethods = (accessToken: string): string[] =>
	(decodePart(tokenParts(accessToken)[1]).amr as { method: string }[]).map((entry) => entry.method);

/** Rewrites the session a browser context holds in its cookies, the way someone with the browser's dev tools can. */
export async function rewriteSession(
	context: BrowserContext,
	baseURL: string,
	change: (session: StoredSession) => void
): Promise<void> {
	const { cookies, key, session } = await readSession(context);
	change(session);
	const value = `base64-${Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')}`;
	await context.clearCookies({ name: /^sb-/ });
	await context.addCookies(
		createChunks(key, value).map((chunk) => ({
			...chunk,
			url: baseURL,
			httpOnly: cookies[0]!.httpOnly,
			secure: cookies[0]!.secure,
			sameSite: 'Lax' as const
		}))
	);
}

/** The parts of a token: header, payload, signature. */
export function tokenParts(token: string): [string, string, string] {
	const parts = token.split('.');
	if (parts.length !== 3) throw new Error('Not a token.');
	return parts as [string, string, string];
}

export const encodePart = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
export const decodePart = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
