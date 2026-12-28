import { askForCode, expect, newUser, sessionCookies, signInOnPage, test } from './fixtures.ts';

test.describe('the layout', () => {
	test("`invalidate('supabase:auth')` asks the server again who is signed in", async ({ page, context, signedIn }) => {
		const email = await newUser();
		await signedIn(email);
		await page.goto('/');
		await expect(page.getByTestId('user')).toHaveText(email);
		await expect(page.getByTestId('state')).toHaveText('signed in');

		// The session ends without the page knowing, as when another tab signs out.
		await context.clearCookies();
		await page.getByRole('button', { name: 'Ask again' }).click();
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await expect(page.getByTestId('user')).toHaveCount(0);
	});

	test('a remote form keeps its answer when the visitor comes back, until the page is loaded anew', async ({
		page
	}) => {
		const email = await newUser();
		await page.goto('/login');
		await askForCode(page, email);

		await page.getByRole('link', { name: 'Home' }).click();
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await page.getByRole('link', { name: 'Sign in' }).click();
		// The second step, for the address asked for before.
		await expect(page.getByTestId('sent')).toContainText(email);

		await page.getByRole('link', { name: 'Use another address' }).click();
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByTestId('sent')).toHaveCount(0);
	});
});

test.describe('with a client in the browser', () => {
	test.skip(({ browserClient }) => !browserClient, 'only the app with a browser client');

	test('a sign-out in the browser reaches the page: the server is asked again', async ({ page, context }) => {
		const email = await newUser();
		await signInOnPage(page, email);
		await expect(page).toHaveURL('/app');
		await page.goto('/');
		await expect(page.getByTestId('browser-client')).toHaveText(email);
		await expect(page.getByTestId('user')).toHaveText(email);

		await page.getByRole('button', { name: 'Sign out in the browser' }).click();
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await expect(page.getByTestId('user')).toHaveCount(0);
		expect(await sessionCookies(context)).toEqual([]);
	});
});
