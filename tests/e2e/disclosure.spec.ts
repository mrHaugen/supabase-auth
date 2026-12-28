import {
	codeFor,
	expect,
	loginForms,
	newAddress,
	newUser,
	test,
	userExists,
	wrongCodeFor,
	type Answer
} from './fixtures.ts';

// [5] The login page must not tell who has an account. What the server
// answers is compared as a whole, with the address taken out.
const without = (email: string, answer: Answer) => ({
	status: answer.status,
	location: answer.location,
	error: answer.error,
	sent: answer.sent,
	setCookies: answer.setCookies,
	html: answer.html.replaceAll(email, 'ADDRESS').replaceAll(encodeURIComponent(email), 'ADDRESS')
});

test.describe('[5] no disclosure of accounts', () => {
	test('asking for a code gives the same answer for a known, an unknown, a refused and a rate-limited address', async ({
		request,
		baseURL,
		newUsers
	}) => {
		const forms = await loginForms(request, baseURL!);

		const known = await newUser();
		const sent = without(known, await forms.send(known));
		expect(sent.sent).toBe(true);
		expect(sent.error).toBeNull();
		expect(sent.status).toBe(200);
		expect(sent.setCookies).toEqual([]);

		// Supabase sends one code per address in 20 seconds (config.toml): this one is not sent.
		const rateLimited = without(known, await forms.send(known));
		expect(rateLimited).toEqual(sent);

		// Not allowed in: nobody was invited (`invited`), or the app's list says no (`list`).
		const unknown = newAddress(newUsers === 'list' ? 'refused' : 'unknown');
		expect(without(unknown, await forms.send(unknown))).toEqual(sent);
		expect(await userExists(unknown)).toBe(false);

		if (newUsers === 'list') {
			// An account made by another app that shares the Supabase project.
			const refused = await newUser('refused');
			expect(without(refused, await forms.send(refused))).toEqual(sent);
		}
	});

	test('an address that gets no code is answered no sooner than one that gets an email could be', async ({
		request,
		baseURL,
		newUsers
	}) => {
		const forms = await loginForms(request, baseURL!);
		const unknown = newAddress(newUsers === 'list' ? 'refused' : 'unknown');

		const started = Date.now();
		const answer = await forms.send(unknown);

		// `answerAfter` of `sendCode`, at its default.
		expect(answer.sent).toBe(true);
		expect(Date.now() - started).toBeGreaterThanOrEqual(1500);
	});

	test('an unknown address is told its code is wrong, like any other, and gets no user', async ({
		request,
		baseURL,
		newUsers
	}) => {
		const forms = await loginForms(request, baseURL!);
		const known = await newUser();
		await forms.send(known);
		const wrong = without(known, await forms.check(known, wrongCodeFor(await codeFor(known))));
		expect(wrong.error).toBe('wrongCode');

		const unknown = newAddress(newUsers === 'list' ? 'refused' : 'unknown');
		await forms.send(unknown);
		expect(without(unknown, await forms.check(unknown, '123456'))).toEqual(wrong);
		expect(await userExists(unknown)).toBe(false);
	});
});

test.describe('the app’s own list', () => {
	test.skip(({ newUsers }) => newUsers !== 'list', 'only the app with its own list');

	test('[5] `notAllowed` is said only after a correct code, and nobody is signed in', async ({ request, baseURL }) => {
		// The account exists (another app made it), which never means access.
		const refused = await newUser('refused');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(refused)).sent).toBe(true);
		const code = await codeFor(refused);

		expect((await forms.check(refused, wrongCodeFor(code))).error).toBe('wrongCode');

		const answer = await forms.check(refused, code);
		expect(answer.status).toBe(200);
		expect(answer.error).toBe('notAllowed');
		const { cookies } = await request.storageState();
		expect(cookies.filter((cookie) => cookie.name.startsWith('sb-') || cookie.name === 'signed_in')).toEqual([]);
		expect((await request.get('/app', { maxRedirects: 0 })).status()).toBe(303);
	});

	test('an address on the list gets a user and signs in', async ({ request, baseURL }) => {
		const email = newAddress('listed');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(email)).sent).toBe(true);
		expect(await userExists(email)).toBe(true);

		const answer = await forms.check(email, await codeFor(email));
		expect(answer.status).toBe(303);
		expect(answer.location).toBe('/app');
	});
});

test.describe('only invited users', () => {
	test.skip(({ newUsers }) => newUsers !== 'invited', 'only the app with invited users');

	test('a correct code for an invited user signs in; an address nobody invited never gets a user', async ({
		request,
		baseURL
	}) => {
		const forms = await loginForms(request, baseURL!);
		const stranger = newAddress('stranger');
		expect((await forms.send(stranger)).sent).toBe(true);
		expect(await userExists(stranger)).toBe(false);

		const invited = await newUser('invited');
		await forms.send(invited);
		const answer = await forms.check(invited, await codeFor(invited));
		expect(answer.status).toBe(303);
		expect(answer.location).toBe('/app');
	});
});
