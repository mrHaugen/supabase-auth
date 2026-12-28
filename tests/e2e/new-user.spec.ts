import {
	askForCode,
	confirmationIsOn,
	expect,
	hasConfirmed,
	loginForms,
	mailedCode,
	newAddress,
	signInMethods,
	storedSession,
	test,
	typeCode,
	userExists,
	visitor
} from './fixtures.ts';

// A person nobody has made a user for, in the app that makes users for the
// addresses on its list. With email confirmation on (config.toml), Supabase
// sends such a person the confirmation email, not the magic link one, and
// keeps its code apart from the one of a magic link. These tests read the
// email itself: the code in it is the one that must work, and stop working.
const LOCKED = /^locked 1[45]$/;

test.describe('a new user', () => {
	test.skip(({ newUsers }) => newUsers !== 'list', 'only the app that makes new users');

	test('gets a code by email and signs in with it', async ({ page, context }) => {
		const email = newAddress('new');
		const confirms = await confirmationIsOn();
		await page.goto('/login');
		await askForCode(page, email);
		expect(await userExists(email)).toBe(true);
		// With confirmation on, the address is not confirmed until the code is typed.
		expect(await hasConfirmed(email)).toBe(!confirms);

		await typeCode(page, await mailedCode(email));
		await expect(page).toHaveURL('/app');
		await expect(page.getByTestId('user')).toHaveText(email);
		expect(await hasConfirmed(email)).toBe(true);
		// The session was started with a code, also when the code confirmed the address.
		expect(signInMethods((await storedSession(context)).access_token)).toEqual(['otp']);
	});

	test('who asks again before signing in gets a new code, and the first one stops working', async ({
		request,
		baseURL
	}) => {
		test.setTimeout(90_000);
		const email = newAddress('new');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(email)).sent).toBe(true);
		const first = await mailedCode(email);

		// Supabase sends one email per address in 20 seconds (config.toml).
		await new Promise((resolve) => setTimeout(resolve, 21_000));
		expect((await forms.send(email)).sent).toBe(true);
		const second = await mailedCode(email, 2);

		if (second !== first) expect((await forms.check(email, first)).error).toBe('wrongCode');
		const answer = await forms.check(email, second);
		expect(answer.status).toBe(303);
		expect(answer.location).toBe('/app');
		expect(await hasConfirmed(email)).toBe(true);
	});

	test('five wrong codes lock the address and replace the code that was sent, at Supabase too', async ({
		request,
		baseURL
	}) => {
		const email = newAddress('new');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(email)).sent).toBe(true);
		const code = await mailedCode(email);
		const wrong = code === '000000' ? '111111' : '000000';

		for (let attempt = 1; attempt <= 4; attempt += 1) {
			expect((await forms.check(email, wrong)).error, `attempt ${attempt}`).toBe('wrongCode');
		}
		expect((await forms.check(email, wrong)).error).toMatch(LOCKED);
		expect((await forms.check(email, code)).error).toMatch(LOCKED);

		// The code in the email is worth nothing at Supabase's own endpoint
		// either, whichever kind of code it is tried as.
		for (const type of ['email', 'signup', 'magiclink'] as const) {
			const direct = await visitor().auth.verifyOtp({ email, token: code, type });
			expect(direct.data.session, type).toBeNull();
			expect(direct.error, type).not.toBeNull();
		}
	});
});
