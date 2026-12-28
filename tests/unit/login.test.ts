import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { sendCode, verifyCode } from '../../src/index.ts';
import { makeHandle } from './helpers/app.ts';
import { COOKIE_NAME, createFakeSupabase, SECRET_KEY, type FakeSupabase } from './helpers/fake-supabase.ts';
import { send, verify } from './helpers/login.ts';
import { setDev } from './stubs/app-env.ts';

let fake: FakeSupabase;
beforeEach(async () => {
	fake = await createFakeSupabase();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => setDev(false));

const ATTEMPT = '/rest/v1/rpc/mrhaugen_auth_attempt';
const VERIFY = '/auth/v1/verify';
const LINK = '/auth/v1/admin/generate_link';

describe('signing in with a code', () => {
	test('a known address gets a code, and the right code signs in', async () => {
		fake.addUser('kari@example.com');

		const sent = await send(' Kari@Example.com ');
		const done = await verify('kari@example.com', '123 456');

		expect(sent).toEqual({ ok: true, email: 'kari@example.com' });
		expect(done.redirectedTo).toBe('/app');
		expect(done.jar.has(COOKIE_NAME) || done.jar.has(`${COOKIE_NAME}.0`)).toBe(true);
	});

	test('asking for a code leaves no cookie behind', async () => {
		fake.addUser('kari@example.com');
		const { request } = await import('./helpers/app.ts');
		const outcome = await request(makeHandle(), { method: 'POST' }, () =>
			sendCode({ newUsers: 'invited' })({ email: 'kari@example.com' })
		);

		expect(outcome.result).toEqual({ ok: true, email: 'kari@example.com' });
		expect(outcome.written).toEqual([]);
	});

	test('the forms take text fields and nothing else', async () => {
		const validate = (schema: typeof sendCode.schema | typeof verifyCode.schema, value: unknown) =>
			schema['~standard'].validate(value);

		expect(await validate(sendCode.schema, { email: 'a@b.no' })).toEqual({ value: { email: 'a@b.no' } });
		expect(await validate(verifyCode.schema, { email: 'a@b.no', code: '123456' })).toEqual({
			value: { email: 'a@b.no', code: '123456' }
		});
		for (const bad of [null, 'a@b.no', {}, { email: 7 }, { email: ['a@b.no'] }, { email: 'a'.repeat(400) }]) {
			expect(await validate(sendCode.schema, bad)).toHaveProperty('issues');
		}
		expect(await validate(verifyCode.schema, { email: 'a@b.no' })).toHaveProperty('issues');
	});

	test('an address or a code that cannot be one is refused without asking Supabase', async () => {
		const address = await send('not-an-address');
		const code = await verify('kari@example.com', '12ab');

		expect(address).toEqual({ ok: false, error: 'invalidEmail', email: 'not-an-address' });
		expect(code.result).toEqual({ ok: false, error: 'invalidCode', email: 'kari@example.com' });
		expect(fake.fetchMock).not.toHaveBeenCalled();
	});

	test('after the code the user lands on the page they came for', async () => {
		fake.addUser('kari@example.com');
		await send('kari@example.com');

		const done = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app' },
			{
				url: 'https://app.test/login?next=%2Fapp%2Forders%3Fpage%3D2'
			}
		);

		expect(done.redirectedTo).toBe('/app/orders?page=2');
	});

	test.each(['https://evil.example/', '//evil.example', '/a/..//evil.example', '/login'])(
		'4. a next of %j ends on the default page',
		async (next) => {
			fake.addUser('kari@example.com');
			await send('kari@example.com');

			const done = await verify(
				'kari@example.com',
				'123456',
				{ afterLogin: '/app' },
				{
					url: `https://app.test/login?next=${encodeURIComponent(next)}`
				}
			);

			expect(done.redirectedTo).toBe('/app');
		}
	);
});

describe('5. no disclosure of accounts', () => {
	test('unknown, not allowed, rate limited and sent all get the same answer', async () => {
		fake.addUser('known@example.com');
		fake.addUser('limited@example.com');
		fake.state.otp.set('limited@example.com', 'rateLimited');
		const allowed = (email: string) => email !== 'refused@example.com';

		const answers = {
			sent: await send('known@example.com'),
			unknown: await send('unknown@example.com'),
			rateLimited: await send('limited@example.com'),
			notAllowed: await send('refused@example.com', { newUsers: allowed }),
			allowedByList: await send('new@example.com', { newUsers: allowed })
		};
		const withoutAddress = Object.values(answers).map(({ email: _email, ...rest }) => rest);

		expect(new Set(withoutAddress.map((answer) => JSON.stringify(answer))).size).toBe(1);
		expect(answers.unknown).toEqual({ ok: true, email: 'unknown@example.com' });
	});

	test('an address that is not allowed is never sent to Supabase and gets no user', async () => {
		await send('refused@example.com', { newUsers: () => false });

		expect(fake.fetchMock.mock.calls.some(([input]) => String(input).includes('/auth/v1/otp'))).toBe(false);
		expect(fake.users.has('refused@example.com')).toBe(false);
	});

	test('"invited" never creates a user, "all" and an access list do', async () => {
		await send('a@example.com', { newUsers: 'invited' });
		await send('b@example.com', { newUsers: 'all' });
		await send('c@example.com', { newUsers: async () => true });

		const created = fake.callsTo('/auth/v1/otp').map((call) => (call.body as { create_user: boolean }).create_user);
		expect(created).toEqual([false, true, true]);
	});

	test('an answer from Supabase about the address is never passed on', async () => {
		fake.addUser('known@example.com');
		fake.state.otp.set('known@example.com', 'serverError');

		expect(await send('known@example.com')).toEqual({ ok: true, email: 'known@example.com' });
	});

	test('when Supabase cannot be reached every address is asked to try again', async () => {
		fake.addUser('known@example.com');
		fake.state.otp.set('known@example.com', 'unreachable');
		fake.state.otp.set('unknown@example.com', 'unreachable');

		const known = await send('known@example.com');
		const unknown = await send('unknown@example.com');

		expect(known).toEqual({ ok: false, error: 'tryAgain', email: 'known@example.com' });
		expect({ ...unknown, email: '' }).toEqual({ ...known, email: '' });
	});

	test('a wrong code for an address that is not allowed says wrong code, not notAllowed', async () => {
		fake.addUser('refused@example.com');
		fake.codes.set('refused@example.com', '123456');

		const { result } = await verify('refused@example.com', '000000', {
			afterLogin: '/app',
			newUsers: () => false
		});

		expect(result).toEqual({ ok: false, error: 'wrongCode', email: 'refused@example.com' });
	});

	test('notAllowed is shown only after a correct code, and nobody is signed in', async () => {
		fake.addUser('refused@example.com');
		fake.codes.set('refused@example.com', '123456');

		const { result, jar, redirectedTo } = await verify('refused@example.com', '123456', {
			afterLogin: '/app',
			newUsers: () => false
		});

		expect(result).toEqual({ ok: false, error: 'notAllowed', email: 'refused@example.com' });
		expect(redirectedTo).toBeNull();
		expect([...jar.keys()].filter((name) => name.startsWith('sb-'))).toEqual([]);
	});

	test('an unknown address and a wrong code get the same answer', async () => {
		fake.addUser('known@example.com');
		fake.codes.set('known@example.com', '123456');

		const known = await verify('known@example.com', '000000');
		const unknown = await verify('unknown@example.com', '000000');

		expect({ ...unknown.result, email: '' }).toEqual({ ...known.result, email: '' });
	});
});

describe('6. too many attempts', () => {
	const wrong = (email = 'kari@example.com') => verify(email, '000000');

	beforeEach(() => {
		fake.addUser('kari@example.com');
		fake.codes.set('kari@example.com', '123456');
	});

	test('the attempt is counted before Supabase judges the code', async () => {
		await wrong();

		const paths = fake.calls.map((call) => call.path);
		expect(paths.indexOf(ATTEMPT)).toBeGreaterThanOrEqual(0);
		expect(paths.indexOf(ATTEMPT)).toBeLessThan(paths.indexOf(VERIFY));
	});

	test('the fifth wrong code locks the address for 15 minutes', async () => {
		const answers = [];
		for (let i = 0; i < 5; i++) answers.push((await wrong()).result);

		expect(answers.slice(0, 4)).toEqual(Array(4).fill({ ok: false, error: 'wrongCode', email: 'kari@example.com' }));
		expect(answers[4]).toEqual({ ok: false, error: 'locked', email: 'kari@example.com', minutes: 15 });
	});

	test('a locked address is refused without asking Supabase, the right code included', async () => {
		for (let i = 0; i < 5; i++) await wrong();
		const judged = fake.callsTo(VERIFY).length;
		fake.codes.set('kari@example.com', '123456');

		const { result, redirectedTo } = await verify('kari@example.com', '123456');

		expect(result).toMatchObject({ ok: false, error: 'locked' });
		expect(redirectedTo).toBeNull();
		expect(fake.callsTo(VERIFY).length).toBe(judged);
	});

	test('a locked address is not sent a new code', async () => {
		for (let i = 0; i < 5; i++) await wrong();

		const answer = await send('kari@example.com');

		expect(answer).toEqual({ ok: false, error: 'locked', email: 'kari@example.com', minutes: 15 });
		expect(fake.callsTo('/auth/v1/otp')).toEqual([]);
	});

	test('many wrong codes at the same time: at most five reach Supabase', async () => {
		const answers = await Promise.all(Array.from({ length: 25 }, () => wrong()));

		expect(fake.callsTo(VERIFY).length).toBe(5);
		expect(answers.filter(({ result }) => result?.error === 'wrongCode').length).toBe(4);
		expect(answers.filter(({ result }) => result?.error === 'locked').length).toBe(21);
		expect(answers.every(({ redirectedTo }) => redirectedTo === null)).toBe(true);
	});

	test('a correct code clears the count', async () => {
		for (let i = 0; i < 4; i++) await wrong();

		const done = await verify('kari@example.com', '123456');

		expect(done.redirectedTo).toBe('/app');
		expect(fake.lock.has('kari@example.com')).toBe(false);
	});

	test.each(['unreachable', 'rateLimited'] as const)(
		'an attempt Supabase never judged (%s) is given back',
		async (behaviour) => {
			await wrong();
			fake.state.verify = behaviour;

			const { result } = await wrong();

			expect(result).toEqual({ ok: false, error: 'tryAgain', email: 'kari@example.com' });
			expect(fake.lock.get('kari@example.com')?.attempts).toBe(1);
		}
	);

	test('when the address is locked its code is replaced', async () => {
		for (let i = 0; i < 5; i++) await wrong();

		expect(fake.callsTo(LINK)[0]?.body).toMatchObject({ type: 'magiclink', email: 'kari@example.com' });
		expect(fake.codes.get('kari@example.com')).not.toBe('123456');
		expect(console.error).not.toHaveBeenCalled();
	});

	test('the code of a user who has not confirmed the address is replaced too', async () => {
		// With email confirmation on, a new user is sent the code of the
		// confirmation email, which Auth keeps apart from that of a magic link.
		fake.state.confirmation = true;
		await send('new@example.com', { newUsers: 'all' });
		expect(fake.users.get('new@example.com')?.confirmed).toBe(false);
		expect(fake.confirmationCodes.get('new@example.com')).toBe('123456');

		for (let i = 0; i < 5; i++) await wrong('new@example.com');
		const { result } = await verify('new@example.com', '123456');

		expect(fake.confirmationCodes.get('new@example.com')).not.toBe('123456');
		expect(fake.codes.get('new@example.com')).not.toBe('123456');
		expect(result).toMatchObject({ error: 'locked' });
		// Replacing the code gave the user no password and confirmed nothing.
		expect(fake.users.get('new@example.com')?.confirmed).toBe(false);
		expect(console.error).not.toHaveBeenCalled();
	});

	test('locking an unknown address makes no user and replaces no code', async () => {
		const answers = [];
		for (let i = 0; i < 5; i++) answers.push((await wrong('nobody@example.com')).result);

		expect(answers[4]).toMatchObject({ error: 'locked' });
		expect(fake.callsTo(LINK)).toEqual([]);
		expect(fake.users.has('nobody@example.com')).toBe(false);
	});

	test.each(['unreachable', 'serverError'] as const)(
		'when the lock cannot be used (%s) the sign-in is refused, the right code included',
		async (behaviour) => {
			fake.state.lockRpc = behaviour;

			const { result, redirectedTo } = await verify('kari@example.com', '123456');

			expect(result).toEqual({ ok: false, error: 'tryAgain', email: 'kari@example.com' });
			expect(redirectedTo).toBeNull();
			expect(fake.callsTo(VERIFY)).toEqual([]);
		}
	);

	test('without the secret key the sign-in is refused, never let through unlocked', async () => {
		const { result } = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app' },
			{
				handle: makeHandle({ secretKey: '' })
			}
		);

		expect(result).toEqual({ ok: false, error: 'tryAgain', email: 'kari@example.com' });
		expect(fake.callsTo(VERIFY)).toEqual([]);
	});

	test('when the lock cannot be read no code is sent', async () => {
		fake.state.lockRpc = 'unreachable';

		expect(await send('kari@example.com')).toEqual({
			ok: false,
			error: 'tryAgain',
			email: 'kari@example.com'
		});
		expect(fake.callsTo('/auth/v1/otp')).toEqual([]);
	});

	test('the lock is asked with the secret key, the sign-in with the publishable key', async () => {
		await wrong();

		expect(fake.callsTo(ATTEMPT)[0]?.authorization).toBe(`Bearer ${SECRET_KEY}`);
		expect(fake.callsTo(VERIFY)[0]?.authorization).not.toContain(SECRET_KEY);
	});
});

describe('8. the code is logged only locally', () => {
	const LOCAL = 'http://127.0.0.1:54321';
	const logged = () => vi.mocked(console.log).mock.calls.map((args) => args.join(' '));

	beforeEach(() => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		fake.addUser('kari@example.com');
	});

	test('in dev against a local Supabase the code and the address are logged together', async () => {
		setDev(true);

		await send('kari@example.com', { newUsers: 'invited' }, makeHandle({ url: LOCAL }));

		const code = fake.codes.get('kari@example.com')!;
		expect(logged()).toHaveLength(1);
		expect(logged()[0]).toContain(code);
		expect(logged()[0]).toContain('kari@example.com');
	});

	test('the logged code signs in a user who has not confirmed the address', async () => {
		setDev(true);
		fake.state.confirmation = true;

		await send('new@example.com', { newUsers: 'all' }, makeHandle({ url: LOCAL }));

		const code = /: (\d{6})$/.exec(logged()[0] ?? '')?.[1];
		expect(logged()).toHaveLength(1);
		expect(fake.confirmationCodes.get('new@example.com')).not.toBe('123456');
		const done = await verify('new@example.com', code ?? '', { afterLogin: '/app' }, { handle: makeHandle({ url: LOCAL }) });
		expect(done.redirectedTo).toBe('/app');
	});

	test.each([
		['dev against a hosted project', true, 'https://project.supabase.test'],
		['dev against an address that only looks local', true, 'https://localhost.evil.example'],
		['a build against a local Supabase', false, LOCAL],
		['a build against a hosted project', false, 'https://project.supabase.test']
	])('%s logs nothing and asks for no code', async (_name, dev, url) => {
		setDev(dev);

		await send('kari@example.com', { newUsers: 'invited' }, makeHandle({ url }));

		expect(logged()).toEqual([]);
		expect(fake.callsTo(LINK)).toEqual([]);
	});

	test('nothing is logged for an address that got no code', async () => {
		setDev(true);

		await send('unknown@example.com', { newUsers: 'invited' }, makeHandle({ url: LOCAL }));
		await send('refused@example.com', { newUsers: () => false }, makeHandle({ url: LOCAL }));

		expect(logged()).toEqual([]);
		expect(fake.callsTo(LINK)).toEqual([]);
		expect(fake.users.has('unknown@example.com')).toBe(false);
	});
});
