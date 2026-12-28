import { askForCode, codeFor, expect, loginForms, newUser, signInOnPage, test, typeCode } from './fixtures.ts';

test.describe('signing in with a code', () => {
	test('lands on the page the app chose, signed in', async ({ page }) => {
		const email = await newUser();
		await signInOnPage(page, email);

		await expect(page).toHaveURL('/app');
		await expect(page.getByTestId('user')).toHaveText(email);
		await expect(page.getByTestId('email')).toHaveText(email);
		await expect(page.getByTestId('secret')).toHaveText(`only for signed-in users (${email})`);
	});

	test('a signed-in user can call the remote functions of the app', async ({ page }) => {
		const email = await newUser();
		await signInOnPage(page, email);
		const before = Number(await page.getByTestId('saved').textContent());

		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByTestId('saved')).toHaveText(String(before + 1));
		await page.getByRole('button', { name: 'Save with a form' }).click();
		await expect(page.getByTestId('saved')).toHaveText(String(before + 2));
	});

	test('returns to the deep link that asked for the sign-in', async ({ page }) => {
		const email = await newUser();
		await page.goto('/app/deep/42?tab=notes');
		const login = new URL(page.url());
		expect(login.pathname).toBe('/login');
		expect(login.searchParams.get('next')).toBe('/app/deep/42?tab=notes');

		await askForCode(page, email);
		await typeCode(page, await codeFor(email));

		await expect(page).toHaveURL('/app/deep/42?tab=notes');
		await expect(page.getByRole('heading')).toHaveText('Deep page 42');
		await expect(page.getByTestId('tab')).toHaveText('notes');
	});

	test('[4] a `next` that leaves the site is refused in the browser', async ({ page }) => {
		const email = await newUser();
		await signInOnPage(page, email, '//evil.example/app');
		await expect(page).toHaveURL('/app');
		await expect(page.getByTestId('email')).toHaveText(email);
	});

	test('[4] only a path on this site is accepted as `next`', async ({ playwright, baseURL }) => {
		const email = await newUser();
		const landsOn = async (next: string) => {
			// A visitor each time: the login page sends on someone who is signed in.
			const request = await playwright.request.newContext({ baseURL });
			const forms = await loginForms(request, baseURL!, next);
			await forms.send(email);
			const answer = await forms.check(email, await codeFor(email));
			await request.dispose();
			expect(answer.status, next).toBe(303);
			return answer.location;
		};

		expect(await landsOn('/app/deep/42?tab=notes#top')).toBe('/app/deep/42?tab=notes#top');
		expect(await landsOn('/a/../app/deep/7')).toBe('/app/deep/7');
		for (const next of [
			'https://evil.example/app',
			'//evil.example/app',
			'/\\evil.example/app',
			'/\t/evil.example/app',
			'/a/..//evil.example/app',
			'javascript:alert(1)',
			'app',
			'/login',
			'/app/../login?next=/login',
			''
		]) {
			expect(await landsOn(next), JSON.stringify(next)).toBe('/app');
		}
	});

	test('a `next` the app does not allow is refused by the code form, the login page and the guard', async ({
		playwright,
		baseURL,
		page,
		signedIn
	}) => {
		// The test app allows no `next` under /api/ (`allowNext` in its hook).
		const email = await newUser();
		for (const next of ['/api/me', '/%61pi/me', '/app/../api/me/']) {
			// A visitor each time: the login page sends on someone who is signed in.
			const request = await playwright.request.newContext({ baseURL });
			const forms = await loginForms(request, baseURL!, next);
			await forms.send(email);
			const answer = await forms.check(email, await codeFor(email));
			await request.dispose();
			expect(answer.status, next).toBe(303);
			expect(answer.location, next).toBe('/app');
		}

		// The login page of the app asks `safeNext` where a signed-in visitor goes.
		await signedIn(email);
		await page.goto('/login?next=%2Fapi%2Fme');
		await expect(page).toHaveURL('/app');
		await page.goto('/login?next=%2Fapp%2Fdeep%2F42');
		await expect(page).toHaveURL('/app/deep/42');
	});
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('signs in with a code, returns to the deep link, and signs out', async ({ page }) => {
		const email = await newUser();
		await page.goto('/app/deep/42?tab=notes');
		expect(new URL(page.url()).pathname).toBe('/login');

		await askForCode(page, email);
		await typeCode(page, await codeFor(email));
		await expect(page).toHaveURL('/app/deep/42?tab=notes');
		await expect(page.getByTestId('user')).toHaveText(email);

		await page.goto('/app');
		await expect(page.getByTestId('secret')).toHaveText(`only for signed-in users (${email})`);

		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page).toHaveURL('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
		await page.goto('/app');
		expect(new URL(page.url()).pathname).toBe('/login');
	});

	test('a wrong code says so and the right one still works', async ({ page }) => {
		const email = await newUser();
		await page.goto('/login');
		await askForCode(page, email);
		const code = await codeFor(email);

		await typeCode(page, code === '000000' ? '111111' : '000000');
		await expect(page.getByTestId('error')).toHaveText('wrongCode');
		await typeCode(page, code);
		await expect(page).toHaveURL('/app');
	});
});
