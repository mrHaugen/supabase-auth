import type { Page } from '@playwright/test';
import {
	askForCode,
	codeFor,
	expect,
	newUser,
	newUserWithPassword,
	rewriteSession,
	sessionCookies,
	signInMethods,
	storedSession,
	test,
	typeCode
} from './fixtures.ts';

const SECRET = 'only for signed-in users';

/** Clicks a button on the probe page and gives the status of the remote call it made. */
async function remoteStatus(page: Page, button: string): Promise<number> {
	const [request] = await Promise.all([
		page.waitForRequest((candidate) => candidate.url().includes('/_app/remote/')),
		page.getByRole('button', { name: button, exact: true }).click()
	]);
	return (await request.response())!.status();
}

// A password proves that someone knows the password, not that they read the
// mail of the address: anyone can sign up at Supabase with an address that is
// not theirs. Only a session started with something sent to the address counts.
test.describe('a session started with a password', () => {
	test('is refused by the pages, the remote functions, the layout and an endpoint', async ({
		page,
		context,
		signedInWithPassword
	}) => {
		const user = await newUserWithPassword();
		const session = await signedInWithPassword(user);
		// It is a session Supabase itself made and signed, for this address.
		expect(signInMethods(session.access_token)).toEqual(['password']);
		expect(session.user.email).toBe(user.email);

		const guarded = await context.request.get('/app', { maxRedirects: 0 });
		expect(guarded.status()).toBe(303);
		expect(guarded.headers()['location']).toBe('/login?next=%2Fapp');
		expect(await guarded.text()).not.toContain(SECRET);

		await page.goto('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await expect(page.getByTestId('user')).toHaveCount(0);

		await page.goto('/probe');
		expect(await remoteStatus(page, 'Query')).toBe(401);
		await expect(page.getByTestId('answer')).toHaveText('error 401');
		expect(await remoteStatus(page, 'Command')).toBe(401);
		await remoteStatus(page, 'Who am I');
		await expect(page.getByTestId('answer')).toHaveText('null');

		expect((await context.request.get('/api/me')).status()).toBe(401);
		// Being refused is not being signed out: the session is still in the cookies.
		expect((await storedSession(context)).access_token).toBe(session.access_token);
	});

	test('is still refused when its token has been refreshed', async ({ context, baseURL, signedInWithPassword }) => {
		const user = await newUserWithPassword();
		const session = await signedInWithPassword(user);
		await rewriteSession(context, baseURL!, (stored) => {
			stored.expires_at = 1;
		});

		const home = await context.request.get('/');
		expect(await home.text()).toContain('signed out');
		// The server did refresh it: the browser holds a new token, which tells the same.
		const refreshed = await storedSession(context);
		expect(refreshed.access_token).not.toBe(session.access_token);
		expect(signInMethods(refreshed.access_token)).toEqual(['password']);

		expect((await context.request.get('/app', { maxRedirects: 0 })).status()).toBe(303);
		expect((await context.request.get('/api/me')).status()).toBe(401);
	});

	test('reaches the login page, with no loop, and signs in there with a code', async ({
		page,
		context,
		signedInWithPassword
	}) => {
		const user = await newUserWithPassword();
		await signedInWithPassword(user);

		const responses: number[] = [];
		page.on('response', (response) => {
			if (response.request().isNavigationRequest()) responses.push(response.status());
		});
		await page.goto('/app/deep/42?tab=notes');
		await expect(page).toHaveURL('/login?next=%2Fapp%2Fdeep%2F42%3Ftab%3Dnotes');
		await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
		// One redirect, to the login page, which answers.
		expect(responses).toEqual([303, 200]);

		await askForCode(page, user.email);
		await typeCode(page, await codeFor(user.email));
		await expect(page).toHaveURL('/app/deep/42?tab=notes');
		await expect(page.getByTestId('user')).toHaveText(user.email);
		expect(signInMethods((await storedSession(context)).access_token)).toEqual(['otp']);
	});
});

test.describe('a session started with a code', () => {
	test('is sent on from the login page, to a safe `next` or the page the app chose', async ({
		page,
		context,
		signedIn
	}) => {
		const email = await newUser();
		const session = await signedIn(email);
		expect(signInMethods(session.access_token)).toEqual(['otp']);

		await page.goto('/login');
		await expect(page).toHaveURL('/app');
		await page.goto('/login?next=%2Fapp%2Fdeep%2F42%3Ftab%3Dnotes');
		await expect(page).toHaveURL('/app/deep/42?tab=notes');

		for (const next of ['//evil.example/app', 'https://evil.example/app', '/login']) {
			const answer = await context.request.get(`/login?next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
			expect(answer.status(), next).toBe(303);
			expect(answer.headers()['location'], next).toBe('/app');
		}
	});

	test('an endpoint answers 401 to a visitor, and to the user who they are', async ({ request, context, signedIn }) => {
		expect((await request.get('/api/me')).status()).toBe(401);

		const email = await newUser();
		await signedIn(email);
		const answer = await context.request.get('/api/me');
		expect(answer.status()).toBe(200);
		expect(await answer.json()).toEqual({ email });
		expect((await sessionCookies(context)).length).toBeGreaterThan(0);
	});
});
