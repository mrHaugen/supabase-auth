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

	// A remote form keeps its answer until the page is loaded again: without
	// more, a visitor who leaves the login page and comes back meets the code
	// step once more. This login page starts over, and sees to that itself.
	test('the login page starts over when the visitor comes back to it', async ({ page }) => {
		const email = await newUser();
		await page.goto('/login');
		await askForCode(page, email);

		await page.getByRole('link', { name: 'Home' }).click();
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await page.getByRole('link', { name: 'Sign in' }).click();
		await expect(page).toHaveURL('/login');
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByTestId('sent')).toHaveCount(0);

		// And when a load sends the visitor there, with the page to return to.
		await askForCode(page, email);
		await page.getByRole('link', { name: 'Private' }).click();
		await expect(page).toHaveURL('/login?next=%2Fprivate');
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByTestId('sent')).toHaveCount(0);
	});

	test('the link on the code step starts over too', async ({ page }) => {
		const email = await newUser();
		await page.goto('/login?next=%2Fapp%2Fdeep%2F42');
		await askForCode(page, email);

		await page.getByRole('link', { name: 'Use another address' }).click();
		await expect(page).toHaveURL('/login?next=%2Fapp%2Fdeep%2F42');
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
