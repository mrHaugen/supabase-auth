import type { Page, Request } from '@playwright/test';
import { decodePart, expect, newUser, test, tokenParts } from './fixtures.ts';

const SECRET = 'only for signed-in users';

/** Clicks a button on the probe page and gives the remote call it made. */
async function remoteCall(page: Page, button: string): Promise<Request> {
	const [request] = await Promise.all([
		page.waitForRequest((candidate) => candidate.url().includes('/_app/remote/')),
		page.getByRole('button', { name: button, exact: true }).click()
	]);
	return request;
}

/** The same call again, saying it comes from another page. The caller chooses these headers. */
async function replay(page: Page, call: Request, claimedPage: string) {
	const claimed = new URL(claimedPage, 'http://localhost');
	return page.context().request.fetch(call.url(), {
		method: call.method(),
		data: call.postDataBuffer() ?? undefined,
		maxRedirects: 0,
		headers: {
			...(await call.allHeaders()),
			'x-sveltekit-pathname': claimed.pathname,
			'x-sveltekit-search': claimed.search
		}
	});
}

const CLAIMED_PAGES = ['/', '/login', '/probe', '/app', '/app/deep/42?tab=notes', '/nowhere'];

test.describe('[3] sign-in before data', () => {
	test('a page in (app) sends a visitor to login before anything is loaded', async ({ request }) => {
		for (const path of ['/app', '/app/deep/42?tab=notes']) {
			const response = await request.get(path, { maxRedirects: 0 });
			expect(response.status(), path).toBe(303);
			const location = new URL(response.headers()['location']!, 'http://localhost');
			expect(location.pathname).toBe('/login');
			expect(location.searchParams.get('next')).toBe(path);
			expect(await response.text()).not.toContain(SECRET);
		}

		const data = await request.get('/app/__data.json', { maxRedirects: 0 });
		const body = await data.text();
		expect(body).not.toContain(SECRET);
		expect(body).toContain('/login');
	});

	// `protect` is asked when a request reaches the server. A link inside the
	// app asks the server only when the page it leads to has a load there: the
	// group has one, in its layout, and that load asks `requireUser()`.
	test('a link into (app) sends a visitor to login too: the load of the group asks', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await page.evaluate(() => ((window as { samePage?: boolean }).samePage = true));

		await page.getByRole('link', { name: 'App', exact: true }).click();

		await expect(page).toHaveURL('/login?next=%2Fapp');
		await expect(page.getByLabel('Email')).toBeVisible();
		// The browser changed page by itself: nothing was asked for by its address.
		expect(await page.evaluate(() => (window as { samePage?: boolean }).samePage)).toBe(true);
	});

	test('a remote call without sign-in is answered 401, whatever page it says it comes from', async ({ page }) => {
		await page.goto('/probe');

		const query = await remoteCall(page, 'Query');
		expect((await query.response())!.status()).toBe(401);
		await expect(page.getByTestId('answer')).toHaveText('error 401');

		const command = await remoteCall(page, 'Command');
		expect((await command.response())!.status()).toBe(401);
		await expect(page.getByTestId('answer')).toHaveText('error 401');

		for (const call of [query, command]) {
			for (const claimed of CLAIMED_PAGES) {
				const response = await replay(page, call, claimed);
				expect(response.status(), `${call.method()} from ${claimed}`).toBe(401);
				expect(await response.text()).not.toContain(SECRET);
			}
		}
	});

	test('a remote call open to everyone is not refused for saying it comes from a page in (app)', async ({ page }) => {
		await page.goto('/probe');
		const call = await remoteCall(page, 'Who am I');
		await expect(page.getByTestId('answer')).toHaveText('null');

		for (const claimed of CLAIMED_PAGES) {
			const response = await replay(page, call, claimed);
			expect(response.status(), claimed).toBe(200);
			expect(await response.text()).not.toContain('redirect');
		}
	});

	test('a signed-in user gets the data, whatever page the call says it comes from', async ({ page, signedIn }) => {
		const email = await newUser();
		await signedIn(email);
		await page.goto('/probe');

		const call = await remoteCall(page, 'Query');
		await expect(page.getByTestId('answer')).toContainText(SECRET);
		await expect(page.getByTestId('answer')).toContainText(email);
		for (const claimed of CLAIMED_PAGES) {
			const response = await replay(page, call, claimed);
			expect(response.status(), claimed).toBe(200);
			expect(await response.text()).toContain(SECRET);
		}
	});
});

test.describe('[9] an anonymous session', () => {
	test('is refused by the pages, the remote functions and the layout', async ({ page, anonymous }) => {
		const session = await anonymous();
		// It is a session Supabase itself made and signed.
		expect(decodePart(tokenParts(session.access_token)[1]).is_anonymous).toBe(true);

		await page.goto('/app');
		const login = new URL(page.url());
		expect(login.pathname).toBe('/login');
		expect(login.searchParams.get('next')).toBe('/app');

		await page.goto('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');

		await page.goto('/probe');
		const query = await remoteCall(page, 'Query');
		expect((await query.response())!.status()).toBe(401);
		await expect(page.getByTestId('answer')).toHaveText('error 401');
		const command = await remoteCall(page, 'Command');
		expect((await command.response())!.status()).toBe(401);
		await remoteCall(page, 'Who am I');
		await expect(page.getByTestId('answer')).toHaveText('null');
	});
});
