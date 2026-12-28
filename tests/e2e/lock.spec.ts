import {
	codeFor,
	expect,
	loginForms,
	newAddress,
	newUser,
	test,
	userExists,
	visitor,
	wrongCodeFor
} from './fixtures.ts';

// [6] Five wrong codes for an address lock it for 15 minutes.
const LOCKED = /^locked 1[45]$/;

test.describe('[6] the lock', () => {
	test('five wrong codes lock the address; the right code is then refused and has been replaced', async ({
		request,
		baseURL
	}) => {
		const email = await newUser();
		const forms = await loginForms(request, baseURL!);
		await forms.send(email);
		const code = await codeFor(email);
		const wrong = wrongCodeFor(code);

		for (let attempt = 1; attempt <= 4; attempt += 1) {
			expect((await forms.check(email, wrong)).error, `attempt ${attempt}`).toBe('wrongCode');
		}
		expect((await forms.check(email, wrong)).error).toMatch(LOCKED);

		// The right code no longer signs in through the app …
		const locked = await forms.check(email, code);
		expect(locked.status).toBe(200);
		expect(locked.error).toMatch(LOCKED);
		expect(locked.setCookies.filter((cookie) => cookie.startsWith('sb-'))).toEqual([]);
		// … and a new code is not sent while the address is locked.
		expect((await forms.send(email)).error).toMatch(LOCKED);

		// The code someone was guessing at was replaced, so it is worth nothing
		// at Supabase's own endpoint either, which the lock does not cover.
		const direct = await visitor().auth.verifyOtp({ email, token: code, type: 'email' });
		expect(direct.data.session).toBeNull();
		expect(direct.error).not.toBeNull();
	});

	test('of 25 wrong codes at once, at most four are tried before the lock', async ({ request, baseURL }) => {
		const email = await newUser();
		const forms = await loginForms(request, baseURL!);
		await forms.send(email);
		const code = await codeFor(email);
		const wrong = wrongCodeFor(code);

		const answers = await Promise.all(Array.from({ length: 25 }, () => forms.check(email, wrong)));
		const words = answers.map((answer) => answer.error ?? `status ${answer.status}`);
		const tried = words.filter((word) => word === 'wrongCode');
		const refused = words.filter((word) => LOCKED.test(word));

		expect(tried.length + refused.length, words.join(', ')).toBe(25);
		expect(tried.length).toBe(4);
		expect((await forms.check(email, code)).error).toMatch(LOCKED);
	});

	test('the right code among many wrong ones at once does not get past the count', async ({ request, baseURL }) => {
		const email = await newUser();
		const forms = await loginForms(request, baseURL!);
		await forms.send(email);
		const code = await codeFor(email);
		const wrong = wrongCodeFor(code);

		// Ten guesses at once: nine wrong, one right. At most five reach Supabase.
		const answers = await Promise.all(
			Array.from({ length: 10 }, (_, index) => forms.check(email, index === 9 ? code : wrong))
		);
		const tried = answers.filter((answer) => answer.error === 'wrongCode' || answer.status === 303);
		expect(tried.length).toBeLessThanOrEqual(5);
		for (const answer of answers) {
			expect(answer.status === 303 || answer.error === 'wrongCode' || LOCKED.test(answer.error ?? '')).toBe(true);
		}
	});

	test('a correct code clears the count', async ({ playwright, baseURL }) => {
		const email = await newUser();
		// Twice, as a visitor each time: the login page sends on someone who is signed in.
		for (const round of ['first', 'second']) {
			const request = await playwright.request.newContext({ baseURL });
			const forms = await loginForms(request, baseURL!);
			await forms.send(email);
			const code = await codeFor(email);

			for (let attempt = 1; attempt <= 4; attempt += 1) {
				const answer = await forms.check(email, wrongCodeFor(code));
				expect(answer.error, `${round} round, attempt ${attempt}`).toBe('wrongCode');
			}
			expect((await forms.check(email, code)).status).toBe(303);
			await request.dispose();
		}
	});

	test('an address without a user is locked the same way, and still gets no user', async ({ request, baseURL }) => {
		// Not invited, and not on the app's list: no app would make this user.
		const email = newAddress('refused');
		const forms = await loginForms(request, baseURL!);
		await forms.send(email);

		for (let attempt = 1; attempt <= 4; attempt += 1) {
			expect((await forms.check(email, '123456')).error).toBe('wrongCode');
		}
		expect((await forms.check(email, '123456')).error).toMatch(LOCKED);
		expect((await forms.send(email)).error).toMatch(LOCKED);
		expect(await userExists(email)).toBe(false);
	});

	test('the lock is for one address: another signs in meanwhile', async ({ request, baseURL }) => {
		const locked = await newUser('locked');
		const other = await newUser('other');
		const forms = await loginForms(request, baseURL!);
		await forms.send(locked);
		for (let attempt = 1; attempt <= 5; attempt += 1) await forms.check(locked, '123456');
		expect((await forms.check(locked, '123456')).error).toMatch(LOCKED);

		await forms.send(other);
		expect((await forms.check(other, await codeFor(other))).status).toBe(303);
	});
});
