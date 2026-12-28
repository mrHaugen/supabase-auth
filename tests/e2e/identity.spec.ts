import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { decodePart, encodePart, expect, newUser, rewriteSession, test, tokenParts } from './fixtures.ts';

// [1] Identity comes from the signature of the token, never from what the
// cookie says. Each test changes the cookie the way the browser's owner can.
test.describe('[1] identity from the signature', () => {
	test.beforeEach(async ({ page, signedIn }) => {
		const email = await newUser('real');
		await signedIn(email);
		await page.goto('/app');
		// The cookie as it was given is a session: what follows is refused for what was changed.
		await expect(page.getByTestId('email')).toHaveText(email);
	});

	const refused = async (page: import('@playwright/test').Page) => {
		await page.goto('/app');
		expect(new URL(page.url()).pathname).toBe('/login');
		await page.goto('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await page.goto('/probe');
		await page.getByRole('button', { name: 'Query' }).click();
		await expect(page.getByTestId('answer')).toHaveText('error 401');
	};

	test('a token whose payload was changed is not signed in', async ({ page, context, baseURL }) => {
		await rewriteSession(context, baseURL!, (session) => {
			const [header, payload, signature] = tokenParts(session.access_token);
			const claims = { ...decodePart(payload), sub: randomUUID(), email: 'boss@example.com' };
			session.access_token = `${header}.${encodePart(claims)}.${signature}`;
		});
		await refused(page);
	});

	test('a token signed with another key is not signed in', async ({ page, context, baseURL }) => {
		const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
		await rewriteSession(context, baseURL!, (session) => {
			const [header, payload] = tokenParts(session.access_token);
			const claims = { ...decodePart(payload), sub: randomUUID(), email: 'boss@example.com' };
			const body = `${header}.${encodePart(claims)}`;
			const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' });
			session.access_token = `${body}.${signature.toString('base64url')}`;
		});
		await refused(page);
	});

	test('a token that claims to need no signature is not signed in', async ({ page, context, baseURL }) => {
		await rewriteSession(context, baseURL!, (session) => {
			const [, payload] = tokenParts(session.access_token);
			const claims = { ...decodePart(payload), sub: randomUUID(), email: 'boss@example.com' };
			session.access_token = `${encodePart({ alg: 'none', typ: 'JWT' })}.${encodePart(claims)}.`;
		});
		await refused(page);
	});

	test('the user the cookie names is not believed: the page shows who the token is for', async ({
		page,
		context,
		baseURL
	}) => {
		const real = await page.getByTestId('email').textContent();
		await rewriteSession(context, baseURL!, (session) => {
			session.user = { ...session.user, id: randomUUID(), email: 'boss@example.com' } as typeof session.user;
		});
		await page.goto('/app');
		await expect(page.getByTestId('email')).toHaveText(real!);
		await expect(page.getByTestId('secret')).toHaveText(`only for signed-in users (${real})`);
		await expect(page.locator('body')).not.toContainText('boss@example.com');
	});
});
