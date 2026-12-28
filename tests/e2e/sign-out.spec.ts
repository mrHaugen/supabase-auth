import { expect, formActions, newUser, post, sessionCookies, stack, test, visitor } from './fixtures.ts';
import { signIn } from '../../src/testing.ts';

// [7] Sign-out ends the session at Supabase and deletes every `sb-` cookie.
test.describe('[7] sign-out', () => {
	test('ends the session at Supabase and deletes every sb- cookie and the hint', async ({
		page,
		context,
		baseURL,
		signedIn
	}) => {
		const email = await newUser();
		const session = await signedIn(email);
		const [first] = await sessionCookies(context);
		const key = first!.name.replace(/\.\d+$/, '');
		// A part left over from a longer token, a code verifier, and the hint.
		await context.addCookies([
			{ name: `${key}.7`, value: 'left-over', url: baseURL! },
			{ name: `${key}-code-verifier`, value: 'left-over', url: baseURL! },
			{ name: 'signed_in', value: '1', url: baseURL! }
		]);

		await page.goto('/app');
		await expect(page.getByTestId('email')).toHaveText(email);
		await page.getByRole('button', { name: 'Sign out' }).click();

		await expect(page).toHaveURL('/');
		await expect(page.getByTestId('state')).toHaveText('signed out');
		const left = (await context.cookies()).filter(
			(cookie) => cookie.name.startsWith('sb-') || cookie.name === 'signed_in'
		);
		expect(left).toEqual([]);
		await page.goto('/app');
		expect(new URL(page.url()).pathname).toBe('/login');

		// At Supabase the session is gone: its tokens are worth nothing.
		const refresh = await visitor().auth.refreshSession({ refresh_token: session.refresh_token });
		expect(refresh.data.session).toBeNull();
		expect(refresh.error).not.toBeNull();
		const user = await visitor().auth.getUser(session.access_token);
		expect(user.data.user).toBeNull();
	});

	test('ends this session only: the same user on another device stays signed in', async ({
		page,
		browser,
		baseURL,
		browserClient,
		signedIn
	}) => {
		const email = await newUser();
		await signedIn(email);
		const other = await browser.newContext({ baseURL });
		const otherSession = await signIn(other, { ...stack, baseURL: baseURL!, browserClient, email });

		await page.goto('/app');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page.getByTestId('state')).toHaveText('signed out');

		const otherPage = await other.newPage();
		await otherPage.goto('/app');
		await expect(otherPage.getByTestId('email')).toHaveText(email);
		await other.close();
		// At Supabase too: the other session can still be refreshed.
		const refresh = await visitor().auth.refreshSession({ refresh_token: otherSession.refresh_token });
		expect(refresh.error).toBeNull();
		expect(refresh.data.session?.user.email).toBe(email);
	});

	test('cannot be triggered with a GET, or with a POST from another site', async ({ context, baseURL, signedIn }) => {
		const email = await newUser();
		await signedIn(email);
		const home = await (await context.request.get('/')).text();
		const [action] = formActions(home);
		expect(action).toContain('/remote=');
		const id = new URLSearchParams(action!.slice(1)).get('/remote')!;

		const stillSignedIn = async (what: string) => {
			expect((await sessionCookies(context)).length, what).toBeGreaterThan(0);
			const app = await context.request.get('/app', { maxRedirects: 0 });
			expect(app.status(), what).toBe(200);
			expect(await app.text()).toContain(email);
		};

		// A link, an image or a redirect on any page can make the browser send these.
		const asLink = await context.request.get(`/${action}`, { maxRedirects: 0 });
		expect(asLink.headers()['set-cookie']).toBeUndefined();
		await stillSignedIn('GET of the form action');

		const asRemote = await context.request.get(`/_app/remote/${id}`, { maxRedirects: 0 });
		expect(asRemote.headers()['set-cookie']).toBeUndefined();
		await stillSignedIn('GET of the remote function');

		const fromElsewhere = await context.request.post(`/${action}`, {
			form: {},
			headers: { origin: 'https://evil.example', accept: 'text/html' },
			maxRedirects: 0
		});
		expect(fromElsewhere.status()).toBe(403);
		await stillSignedIn('POST from another site');

		// The same POST from the app's own page signs out.
		const own = await post(context.request, baseURL!, `/${action}`, {});
		expect(own.status).toBe(303);
		expect(own.location).toBe('/');
		expect(await sessionCookies(context)).toEqual([]);
	});
});
