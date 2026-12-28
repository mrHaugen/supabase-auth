import {
	codeFor,
	expect,
	loginForms,
	newUser,
	rewriteSession,
	sessionCookies,
	signInOnPage,
	storedSession,
	test
} from './fixtures.ts';

const attributes = (setCookie: string) =>
	setCookie
		.split(';')
		.slice(1)
		.map((part) => part.trim().toLowerCase());

test.describe('[10] the cookies of a session', () => {
	test('the Set-Cookie of a sign-in hides the session from scripts unless the app has a browser client', async ({
		request,
		baseURL,
		browserClient
	}) => {
		const email = await newUser();
		const forms = await loginForms(request, baseURL!);
		await forms.send(email);
		const answer = await forms.check(email, await codeFor(email));
		expect(answer.status).toBe(303);

		const session = answer.setCookies.filter((cookie) => cookie.startsWith('sb-'));
		expect(session.length).toBeGreaterThan(0);
		for (const cookie of session) {
			const flags = attributes(cookie);
			expect(flags, cookie.slice(0, 20)).toContain('path=/');
			expect(flags).toContain('samesite=lax');
			// The built app is not in dev.
			expect(flags).toContain('secure');
			expect(flags.some((flag) => flag.startsWith('domain'))).toBe(false);
			expect(flags.includes('httponly')).toBe(!browserClient);
		}

		// The hint holds no token: its whole value is `1`.
		const hint = answer.setCookies.filter((cookie) => cookie.startsWith('signed_in='));
		expect(hint).toHaveLength(1);
		expect(hint[0]).toMatch(/^signed_in=1;/);
		expect(attributes(hint[0]!)).not.toContain('httponly');
	});

	test('a script on the page reads the session only when the app has a browser client', async ({
		page,
		context,
		browserClient
	}) => {
		const email = await newUser();
		await signInOnPage(page, email);
		await expect(page).toHaveURL('/app');

		const stored = await sessionCookies(context);
		expect(stored.length).toBeGreaterThan(0);
		for (const cookie of stored) {
			expect(cookie.httpOnly).toBe(!browserClient);
			expect(cookie.sameSite).toBe('Lax');
			expect(cookie.secure).toBe(true);
			// Host-only: no Domain was sent.
			expect(cookie.domain).toBe('localhost');
		}

		const readable = await page.evaluate(() => document.cookie);
		expect(readable).toContain('signed_in=1');
		expect(readable.includes('sb-')).toBe(browserClient);

		await page.goto('/');
		if (browserClient) {
			// The client in the browser finds the same session in the cookies.
			await expect(page.getByTestId('browser-client')).toHaveText(email);
		} else {
			await expect(page.getByTestId('browser-client')).toHaveCount(0);
		}
	});

	test('the hint cookie alone gives no access', async ({ page, context, baseURL }) => {
		await context.addCookies([{ name: 'signed_in', value: '1', url: baseURL! }]);
		await page.goto('/app');
		expect(new URL(page.url()).pathname).toBe('/login');
		await page.goto('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
	});
});

test.describe('[2] no cookies or tokens in page data', () => {
	test('the HTML and __data.json of a signed-in user hold no token', async ({ context, signedIn }) => {
		const email = await newUser();
		const session = await signedIn(email);
		const cookies = await sessionCookies(context);
		const secrets = [
			session.access_token,
			...session.access_token.split('.'),
			session.refresh_token,
			...cookies.map((cookie) => cookie.value),
			...cookies.map((cookie) => cookie.value.slice(0, 48)),
			'access_token',
			'refresh_token',
			'provider_token'
		];

		for (const path of ['/', '/app', '/app/deep/42?tab=notes', '/__data.json', '/app/__data.json']) {
			const response = await context.request.get(path);
			expect(response.status(), path).toBe(200);
			const body = await response.text();
			// The page is the signed-in one, so there was something to leak.
			expect(body, path).toContain(email);
			for (const secret of secrets) expect(body.includes(secret), `${path} holds ${secret.slice(0, 12)}…`).toBe(false);
		}
	});
});

test.describe('a session that is refreshed', () => {
	test('the response that carries the new cookie may not be stored by a shared cache', async ({
		context,
		baseURL,
		signedIn
	}) => {
		const email = await newUser();
		await signedIn(email);

		const plain = await context.request.get('/');
		expect(plain.headersArray().some((header) => header.name.toLowerCase() === 'set-cookie')).toBe(false);

		// The access token is said to have run out: the server refreshes the session.
		await rewriteSession(context, baseURL!, (session) => {
			session.expires_at = 1;
		});
		const refreshed = await context.request.get('/');
		const setCookies = refreshed
			.headersArray()
			.filter((header) => header.name.toLowerCase() === 'set-cookie')
			.map((header) => header.value);
		expect(setCookies.some((cookie) => cookie.startsWith('sb-'))).toBe(true);
		expect(refreshed.headers()['cache-control']).toBe('private, no-store');
		expect(await refreshed.text()).toContain(email);
	});
});

test.describe('a session the browser refreshes itself', () => {
	test.skip(({ browserClient }) => !browserClient, 'only the app with a browser client');

	test('keeps `Secure` and the other attributes on the cookies it writes again', async ({ page, context }) => {
		const email = await newUser();
		await signInOnPage(page, email);
		await expect(page).toHaveURL('/app');
		const before = await storedSession(context);

		await page.goto('/');
		await expect(page.getByTestId('browser-client')).toHaveText(email);
		await page.getByRole('button', { name: 'Refresh in the browser' }).click();
		await expect(page.getByTestId('refreshed')).toHaveText('refreshed');

		// The browser holds the new session, and nothing else …
		const after = await storedSession(context);
		expect(after.refresh_token).not.toBe(before.refresh_token);
		const stored = await sessionCookies(context);
		expect(stored.length).toBeGreaterThan(0);
		for (const cookie of stored) {
			// … in cookies set as the server sets them.
			expect(cookie.secure, cookie.name).toBe(true);
			expect(cookie.sameSite).toBe('Lax');
			expect(cookie.path).toBe('/');
			expect(cookie.domain).toBe('localhost');
			expect(cookie.httpOnly).toBe(false);
		}

		// The server reads it too.
		await page.goto('/app');
		await expect(page.getByTestId('email')).toHaveText(email);
	});
});
