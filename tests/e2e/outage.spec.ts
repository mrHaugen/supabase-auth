import type { APIResponse, BrowserContext, Page } from '@playwright/test';
import { expect, newUser, rewriteSession, storedSession, test } from './fixtures.ts';

// The app of this project reaches Supabase through tests/e2e/outage-proxy.mjs,
// which these tests tell to fail. An outage is not a sign-out: while a token
// cannot be refreshed, nobody is trusted and nobody loses their session.

const SECRET = 'only for signed-in users';

async function supabaseIs(proxy: string, mode: 'ok' | 'down' | '503' | '429'): Promise<void> {
	const answer = await fetch(`${proxy}/__outage`, { method: 'POST', body: mode });
	if (!answer.ok) throw new Error(`The proxy did not take the mode ${mode}.`);
}

const setCookies = (response: APIResponse) =>
	response
		.headersArray()
		.filter((header) => header.name.toLowerCase() === 'set-cookie')
		.map((header) => header.value.split('=')[0]);

/** The session cookies and the hint, as the browser holds them. */
const held = async (context: BrowserContext) =>
	(await context.cookies())
		.filter((cookie) => cookie.name.startsWith('sb-') || cookie.name === 'signed_in')
		.map((cookie) => `${cookie.name}=${cookie.value}`)
		.sort();

/** Clicks a button on the probe page and gives the status of the remote call it made. */
async function remoteStatus(page: Page, button: string): Promise<number> {
	const [request] = await Promise.all([
		page.waitForRequest((candidate) => candidate.url().includes('/_app/remote/')),
		page.getByRole('button', { name: button, exact: true }).click()
	]);
	return (await request.response())!.status();
}

test.beforeEach(({ supabaseUrl }) => supabaseIs(supabaseUrl, 'ok'));
test.afterEach(({ supabaseUrl }) => supabaseIs(supabaseUrl, 'ok'));

const OUTAGES = [
	['down', 'cannot be reached'],
	['503', 'answers 503'],
	['429', 'answers 429, a rate limit']
] as const;

test.describe('a token that must be refreshed while Supabase is away', () => {
	for (const [mode, what] of OUTAGES) {
		test(`Supabase ${what}: 503, the cookies stay, and the next request works`, async ({
			page,
			context,
			baseURL,
			supabaseUrl,
			signedIn
		}) => {
			const email = await newUser();
			await signedIn(email);
			await context.addCookies([{ name: 'signed_in', value: '1', url: baseURL! }]);
			// The access token is said to have run out: the server must refresh the session.
			await rewriteSession(context, baseURL!, (session) => {
				session.expires_at = 1;
			});
			const before = await storedSession(context);
			const cookies = await held(context);
			expect(cookies.length).toBeGreaterThan(1);

			await supabaseIs(supabaseUrl, mode);

			// A page behind `protect`: not the page, and not the login page either.
			const guarded = await context.request.get('/app', { maxRedirects: 0 });
			expect(guarded.status()).toBe(503);
			expect(await guarded.text()).not.toContain(SECRET);
			expect(setCookies(guarded)).toEqual([]);

			// Remote functions that need a sign-in; the one open to everyone sees nobody.
			await page.goto('/probe');
			expect(await remoteStatus(page, 'Query')).toBe(503);
			await expect(page.getByTestId('answer')).toHaveText('error 503');
			expect(await remoteStatus(page, 'Command')).toBe(503);
			await expect(page.getByTestId('answer')).toHaveText('error 503');
			expect(await remoteStatus(page, 'Who am I')).toBe(200);
			await expect(page.getByTestId('answer')).toHaveText('null');

			// A public page is served, to nobody: the token that ran out is not trusted.
			const home = await context.request.get('/');
			expect(home.status()).toBe(200);
			const html = await home.text();
			expect(html).toContain('signed out');
			expect(html).not.toContain(email);
			expect(setCookies(home)).toEqual([]);

			// Through all of it the browser kept its session and the hint.
			expect(await held(context)).toEqual(cookies);

			await supabaseIs(supabaseUrl, 'ok');
			const again = await context.request.get('/app', { maxRedirects: 0 });
			expect(again.status()).toBe(200);
			expect(await again.text()).toContain(email);
			expect((await storedSession(context)).access_token).not.toBe(before.access_token);
			expect((await context.cookies()).some((cookie) => cookie.name === 'signed_in')).toBe(true);
		});
	}

	test('a refresh token Supabase refuses is still a sign-out', async ({ context, baseURL, signedIn }) => {
		const email = await newUser();
		await signedIn(email);
		await context.addCookies([{ name: 'signed_in', value: '1', url: baseURL! }]);
		await rewriteSession(context, baseURL!, (session) => {
			session.expires_at = 1;
			session.refresh_token = 'nosuchtoken00';
		});

		// Supabase answers, and its answer is no.
		const guarded = await context.request.get('/app', { maxRedirects: 0 });
		expect(guarded.status()).toBe(303);
		expect(guarded.headers()['location']).toBe('/login?next=%2Fapp');
		expect(await held(context)).toEqual([]);
	});
});

test.describe('a token that has not run out', () => {
	test('is checked without Supabase, so its user stays signed in through an outage', async ({
		context,
		supabaseUrl,
		signedIn
	}) => {
		const email = await newUser();
		await signedIn(email);
		// The server has the project's public keys from an earlier request.
		expect((await context.request.get('/app')).status()).toBe(200);

		await supabaseIs(supabaseUrl, 'down');
		const guarded = await context.request.get('/app', { maxRedirects: 0 });
		expect(guarded.status()).toBe(200);
		expect(await guarded.text()).toContain(email);
	});
});
