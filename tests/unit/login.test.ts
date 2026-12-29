import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { sendCode, verifyCode } from '../../src/index.ts';
import { makeHandle, request } from './helpers/app.ts';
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
			sendCode({ newUsers: 'invited', answerAfter: 0 })({ email: 'kari@example.com' })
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

	test('a next the app does not allow ends on the default page; one it allows is followed', async () => {
		const handle = makeHandle({ allowNext: (path) => !path.startsWith('/oauth/') });
		const landsOn = async (next: string) => {
			fake.addUser('kari@example.com');
			fake.codes.set('kari@example.com', '123456');
			const url = `https://app.test/login?next=${encodeURIComponent(next)}`;
			return (await verify('kari@example.com', '123456', { afterLogin: '/app' }, { url, handle })).redirectedTo;
		};

		expect(await landsOn('/oauth/authorize?client_id=x')).toBe('/app');
		expect(await landsOn('/%6Fauth/authorize')).toBe('/app');
		expect(await landsOn('/app/orders?page=2')).toBe('/app/orders?page=2');
	});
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

/** An error as a database driver throws it: its message holds an address of the database and one of a person. */
const secretive = () =>
	Object.assign(new Error('connect to postgres://app:hunter2@db.internal:5432/app failed for kari@example.com'), {
		name: 'PostgresError',
		code: 'ECONNREFUSED'
	});

// What the app's own functions throw is the app's: a message can hold the
// address of a database or of a person. The log says that the function
// failed, and the name and the code of the error.
describe("what the app's functions throw is not written in the log", () => {
	const logged = () =>
		[console.error, console.warn, console.log].flatMap((fn) => vi.mocked(fn).mock?.calls ?? []).join(' ');
	const errors = () => vi.mocked(console.error).mock.calls.map((args) => args.join(' '));
	const failing = () => {
		throw secretive();
	};

	beforeEach(() => {
		fake.addUser('kari@example.com');
		fake.codes.set('kari@example.com', '123456');
	});

	test('`newUsers` of sendCode: the name and the code of the error, never its message', async () => {
		const answer = await send('kari@example.com', { newUsers: failing });

		expect(answer).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(errors()).toEqual(['[supabase-auth] newUsers failed: PostgresError ECONNREFUSED']);
		expect(logged()).not.toMatch(/postgres:|hunter2|db\.internal|kari/);
	});

	test('`newUsers` and `allow` of verifyCode: the same', async () => {
		const byList = await verify('kari@example.com', '123456', { newUsers: failing });
		fake.codes.set('kari@example.com', '123456');
		const byUser = await verify('kari@example.com', '123456', { allow: failing });

		expect(byList.result).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(byUser.result).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(errors()).toEqual([
			'[supabase-auth] newUsers failed: PostgresError ECONNREFUSED',
			'[supabase-auth] allow failed: PostgresError ECONNREFUSED'
		]);
		expect(logged()).not.toMatch(/postgres:|hunter2|db\.internal|kari/);
	});

	test.each([
		['a text', 'kari@example.com is not in postgres://db.internal', 'unknown'],
		['nothing', undefined, 'unknown'],
		['an error without a code', new Error('kari@example.com'), 'Error'],
		['a code that is a number', Object.assign(new Error('kari@example.com'), { code: 28000 }), 'Error 28000'],
		[
			'a name and a code that are no plain words',
			Object.assign(new Error('x'), { name: 'kari@example.com', code: 'postgres://db.internal' }),
			'unknown'
		],
		['an object with a code', { code: '42P01', message: 'relation "kari@example.com" does not exist' }, '42P01']
	])('whatever is thrown, only a plain name and code are written: %s', async (_name, thrown, kind) => {
		const answer = await send('kari@example.com', {
			newUsers: () => {
				throw thrown;
			}
		});

		expect(answer).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(errors()).toEqual([`[supabase-auth] newUsers failed: ${kind}`]);
		expect(logged()).not.toMatch(/postgres:|db\.internal|kari/);
	});
});

// `newUsers` knows only the address. An app whose access list is keyed on the
// user id says no with `allow`, asked after a correct code.
describe('the app refuses by user after a correct code', () => {
	const LOGOUT = '/auth/v1/logout';
	const withHint = () => makeHandle({ siteHint: {} });
	const sessionCookies = (jar: Map<string, string>) => [...jar.keys()].filter((name) => name.startsWith('sb-'));
	let userId: string;

	beforeEach(() => {
		userId = fake.addUser('kari@example.com').id;
		fake.codes.set('kari@example.com', '123456');
	});

	test('it is asked once, with the user id and the address of the token Supabase answered with', async () => {
		const allow = vi.fn(() => true);

		const done = await verify(' Kari@Example.com', '123456', { afterLogin: '/app', allow }, { handle: withHint() });

		expect(allow.mock.calls).toEqual([[{ userId, email: 'kari@example.com' }]]);
		expect(done.redirectedTo).toBe('/app');
		expect(sessionCookies(done.jar)).not.toEqual([]);
		expect(done.jar.get('signed_in')).toBe('1');
	});

	test.each([
		['no', () => false],
		['no, later', async () => false],
		['something that is not true', () => 'yes' as unknown as boolean]
	])('%s: notAllowed, the session is ended, the cookies are removed and no hint is set', async (_name, allow) => {
		const { result, jar, written, redirectedTo } = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app', allow },
			{ handle: withHint() }
		);

		expect(result).toEqual({ ok: false, error: 'notAllowed', email: 'kari@example.com' });
		expect(redirectedTo).toBeNull();
		expect(sessionCookies(jar)).toEqual([]);
		expect(written.filter(({ name }) => name === 'signed_in')).toEqual([]);
		// The session Supabase just made is ended there, this one only.
		expect(fake.callsTo(LOGOUT)).toHaveLength(1);
		expect(fake.fetchMock.mock.calls.some(([input]) => String(input).includes(`${LOGOUT}?scope=local`))).toBe(true);
	});

	test.each([
		[
			'throws',
			() => {
				throw secretive();
			}
		],
		['rejects', () => Promise.reject(secretive())]
	])('when it %s: tryAgain, with the same clean-up', async (_name, allow) => {
		const { result, jar, written, redirectedTo } = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app', allow },
			{ handle: withHint() }
		);

		expect(result).toEqual({ ok: false, error: 'tryAgain', email: 'kari@example.com' });
		expect(redirectedTo).toBeNull();
		expect(sessionCookies(jar)).toEqual([]);
		expect(written.filter(({ name }) => name === 'signed_in')).toEqual([]);
		expect(fake.callsTo(LOGOUT)).toHaveLength(1);
		// That it failed and what kind of error it was, never what the error said.
		expect(vi.mocked(console.error).mock.calls.map((args) => args.join(' '))).toEqual([
			'[supabase-auth] allow failed: PostgresError ECONNREFUSED'
		]);
	});

	test.each([
		['no', () => false, 'notAllowed'],
		[
			'a failure',
			() => {
				throw new Error('down');
			},
			'tryAgain'
		]
	])('after %s the attempts of the address are cleared: the code was right', async (_name, allow, error) => {
		for (let i = 0; i < 4; i++) await verify('kari@example.com', '000000', { allow });
		expect(fake.lock.get('kari@example.com')?.attempts).toBe(4);

		const { result } = await verify('kari@example.com', '123456', { allow });

		expect(result).toMatchObject({ error });
		expect(fake.lock.has('kari@example.com')).toBe(false);
	});

	test.each([
		['does not answer', 'hang', (): boolean => false, 'notAllowed'],
		['cannot be reached', 'unreachable', (): boolean => false, 'notAllowed'],
		[
			'does not answer, after a failure of `allow`',
			'hang',
			(): boolean => {
				throw new Error('down');
			},
			'tryAgain'
		]
	] as const)(
		'when Supabase %s as the session is ended, the refusal is answered and the cookies are removed all the same',
		async (_name, behaviour, allow, error) => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
			try {
				fake.state.logout = behaviour;
				const other = fake.cookiesFor(await fake.sessionFor(fake.addUser('other@example.com')));
				const started = Date.now();

				let settled = false;
				const pending = verify('kari@example.com', '123456', { allow }, { cookies: other, handle: withHint() }).finally(
					() => (settled = true)
				);
				while (!settled && Date.now() - started < 60_000) {
					await vi.advanceTimersByTimeAsync(250);
					await new Promise((resolve) => setImmediate(resolve));
				}
				expect(settled, 'the form was answered').toBe(true);
				const { result, jar, redirectedTo } = await pending;

				expect(result).toEqual({ ok: false, error, email: 'kari@example.com' });
				expect(redirectedTo).toBeNull();
				expect(sessionCookies(jar)).toEqual([]);
				expect(fake.callsTo(LOGOUT)).toHaveLength(1);
				// The patience of `signOut()`, three seconds, and the steps this clock takes around it.
				expect(Date.now() - started).toBeLessThan(6000);
			} finally {
				vi.useRealTimers();
			}
		}
	);

	test('it is not asked before the code is right, and a wrong code says nothing of access', async () => {
		const allow = vi.fn(() => false);

		const wrong = await verify('kari@example.com', '000000', { allow });
		const unknown = await verify('unknown@example.com', '000000', { allow });
		const invalid = await verify('kari@example.com', '12ab', { allow });
		fake.state.lockRpc = 'unreachable';
		const unlocked = await verify('kari@example.com', '123456', { allow });

		expect(wrong.result).toEqual({ ok: false, error: 'wrongCode', email: 'kari@example.com' });
		expect({ ...unknown.result, email: '' }).toEqual({ ...wrong.result, email: '' });
		expect(invalid.result).toMatchObject({ error: 'invalidCode' });
		expect(unlocked.result).toMatchObject({ error: 'tryAgain' });
		expect(allow).not.toHaveBeenCalled();
	});

	test('an address the list of `newUsers` refuses is refused there, and `allow` is not asked', async () => {
		const allow = vi.fn(() => true);

		const { result, jar } = await verify('kari@example.com', '123456', { newUsers: () => false, allow });

		expect(result).toMatchObject({ error: 'notAllowed' });
		expect(allow).not.toHaveBeenCalled();
		expect(sessionCookies(jar)).toEqual([]);
	});

	test('both are asked when both say yes, the address first', async () => {
		const asked: string[] = [];
		const newUsers = (email: string) => asked.push(`newUsers ${email}`) > 0;
		const allow = ({ email }: { email: string }) => asked.push(`allow ${email}`) > 0;

		const done = await verify('kari@example.com', '123456', { afterLogin: '/app', newUsers, allow });

		expect(done.redirectedTo).toBe('/app');
		expect(asked).toEqual(['newUsers kari@example.com', 'allow kari@example.com']);
	});

	test('the session someone else had in this browser goes too', async () => {
		const other = fake.cookiesFor(await fake.sessionFor(fake.addUser('other@example.com')));

		const { jar } = await verify('kari@example.com', '123456', { allow: () => false }, { cookies: other });

		expect(sessionCookies(jar)).toEqual([]);
	});

	test('a token whose signature does not hold names no user: `allow` is not asked and nobody is signed in', async () => {
		fake.state.forgedTokens = true;
		const allow = vi.fn(() => true);

		const { result, jar, redirectedTo } = await verify('kari@example.com', '123456', { allow });

		expect(result).toEqual({ ok: false, error: 'tryAgain', email: 'kari@example.com' });
		expect(redirectedTo).toBeNull();
		expect(allow).not.toHaveBeenCalled();
		expect(sessionCookies(jar)).toEqual([]);
	});

	test('without `allow` a correct code signs in as before', async () => {
		const done = await verify('kari@example.com', '123456', { afterLogin: '/app' });

		expect(done.redirectedTo).toBe('/app');
		expect(fake.callsTo(LOGOUT)).toEqual([]);
	});
});

describe('the server says when no code was sent', () => {
	const warnings = () => vi.mocked(console.warn).mock.calls.map((args) => args.join(' '));
	const everythingLogged = () =>
		[console.warn, console.error, console.log].flatMap((fn) => vi.mocked(fn).mock?.calls ?? []).join(' ');

	test.each([
		['the limit for one address', 'rateLimited', 'over_email_send_rate_limit (429)'],
		['the limit for the whole project', 'projectLimit', 'over_email_send_rate_limit (429)'],
		['an address Supabase will not send to', 'notAuthorized', 'email_address_not_authorized (400)'],
		// auth-js passes on no error code for a 5xx, only the status.
		['a failure to send', 'serverError', 'unknown (500)']
	] as const)('%s: a warning with the error code of Supabase, never the address', async (_name, behaviour, code) => {
		fake.addUser('kari@example.com');
		fake.state.otp.set('kari@example.com', behaviour);

		const answer = await send('kari@example.com');

		expect(answer).toEqual({ ok: true, email: 'kari@example.com' });
		expect(warnings()).toEqual([`[supabase-auth] no code was sent: ${code}`]);
		expect(everythingLogged()).not.toContain('kari');
	});

	test('sign-ups turned off in the project is said too, when the app lets everyone in', async () => {
		// With `newUsers: 'all'` the app asks Supabase to make the user.
		fake.state.otp.set('new@example.com', 'unknown');

		await send('new@example.com', { newUsers: 'all' });

		expect(warnings()).toEqual(['[supabase-auth] no code was sent: otp_disabled (422)']);
	});

	test('nothing is said for what is no fault: a code that was sent, an address without a user, one not on the list', async () => {
		fake.addUser('kari@example.com');

		await send('kari@example.com');
		await send('unknown@example.com', { newUsers: 'invited' });
		await send('refused@example.com', { newUsers: () => false });

		expect(warnings()).toEqual([]);
	});

	test('an error code that is not a plain word is not written out', async () => {
		fake.addUser('kari@example.com');
		// The lock is asked first; the next answer is the one for sending the code.
		fake.fetchMock.mockImplementationOnce(async () => Response.json(null));
		fake.fetchMock.mockImplementationOnce(async () =>
			Response.json({ code: 400, error_code: 'kari@example.com is strange', msg: 'x' }, { status: 400 })
		);

		await send('kari@example.com');

		expect(warnings().at(-1)).toBe('[supabase-auth] no code was sent: unknown (400)');
		expect(everythingLogged()).not.toContain('kari');
	});
});

describe('the page is told to try again only when that tells nothing about accounts', () => {
	const tryAgain = (email: string) => ({ ok: false, error: 'tryAgain', email });
	const sent = (email: string) => ({ ok: true, email });

	test("with newUsers: 'all', the email limit of the whole project is told", async () => {
		fake.addUser('known@example.com');
		fake.state.otp.set('known@example.com', 'projectLimit');
		fake.state.otp.set('new@example.com', 'projectLimit');

		const known = await send('known@example.com', { newUsers: 'all' });
		const unknown = await send('new@example.com', { newUsers: 'all' });

		expect(known).toEqual(tryAgain('known@example.com'));
		expect(unknown).toEqual(tryAgain('new@example.com'));
	});

	test("with newUsers: 'all', the limit for one address is not told: it says someone just asked for it", async () => {
		fake.addUser('known@example.com');
		fake.state.otp.set('known@example.com', 'rateLimited');

		expect(await send('known@example.com', { newUsers: 'all' })).toEqual(sent('known@example.com'));
	});

	test.each([
		['only invited users', 'invited' as const],
		["the app's own list", () => true]
	])('with %s the project limit is not told: an address that is not let in never meets it', async (_name, newUsers) => {
		fake.addUser('known@example.com');
		fake.state.otp.set('known@example.com', 'projectLimit');

		expect(await send('known@example.com', { newUsers })).toEqual(sent('known@example.com'));
		// The answer an address without a user, or one off the list, gets all along.
		expect(await send('unknown@example.com', { newUsers: 'invited' })).toEqual(sent('unknown@example.com'));
	});

	test("with newUsers: 'all', any other answer of Supabase stays on the server", async () => {
		for (const behaviour of ['notAuthorized', 'serverError', 'unknown'] as const) {
			fake.state.otp.set('new@example.com', behaviour);
			expect(await send('new@example.com', { newUsers: 'all' }), behaviour).toEqual(sent('new@example.com'));
		}
	});
});

// Asking for a code is quick for an address that gets none and slower when an
// email is sent. Where not everyone gets a code, the form answers no sooner
// than a set time, whatever happened.
describe('the time does not tell who has an account', () => {
	const OTP = '/auth/v1/otp';
	const LOCAL = 'http://127.0.0.1:54321';
	const onList = (email: string) => !email.startsWith('refused');
	type Options = Parameters<typeof sendCode>[0];

	beforeEach(() => {
		// `setImmediate` stays real: `timed` waits with it for work that is not a timer.
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
		fake.addUser('known@example.com');
		// Sending an email takes its time.
		fake.state.slow.set(OTP, 400);
	});
	afterEach(() => vi.useRealTimers());

	/** The answer, and after how many milliseconds on the server's clock it came. */
	async function timed(email: string, options: Options, handle = makeHandle()) {
		const started = Date.now();
		let after = -1;
		let outcome: Awaited<ReturnType<typeof request<Awaited<ReturnType<ReturnType<typeof sendCode>>>>>> | undefined;
		void request(handle, { url: 'https://app.test/login', method: 'POST' }, async () => {
			const answer = await sendCode(options)({ email });
			after = Date.now() - started;
			return answer;
		}).then((value) => (outcome = value));
		while (!outcome) {
			await vi.advanceTimersByTimeAsync(25);
			await new Promise((resolve) => setImmediate(resolve));
		}
		if (outcome.thrown) throw outcome.thrown;
		return { answer: outcome.result!, after };
	}

	test("with 'invited', an address with a user and one without are answered at the same time", async () => {
		// Supabase refuses an address without a user at once.
		const known = await timed('known@example.com', { newUsers: 'invited' });
		fake.state.slow.delete(OTP);
		const unknown = await timed('unknown@example.com', { newUsers: 'invited' });

		expect(known).toEqual({ answer: { ok: true, email: 'known@example.com' }, after: 1500 });
		expect(unknown).toEqual({ answer: { ok: true, email: 'unknown@example.com' }, after: 1500 });
		expect(fake.callsTo(OTP)).toHaveLength(2);
	});

	test('with a list, an address on it and one that never reaches Supabase are answered at the same time', async () => {
		const listed = await timed('known@example.com', { newUsers: onList });
		const refused = await timed('refused@example.com', { newUsers: onList });

		expect(listed).toEqual({ answer: { ok: true, email: 'known@example.com' }, after: 1500 });
		expect(refused).toEqual({ answer: { ok: true, email: 'refused@example.com' }, after: 1500 });
		expect(fake.callsTo(OTP)).toHaveLength(1);
	});

	test('with a list, an outage of Supabase does not tell who is on it: the same answer at the same time', async () => {
		// Only an address on the list is ever sent to Supabase, so only that one meets the outage.
		fake.state.otp.set('known@example.com', 'unreachable');

		const listed = await timed('known@example.com', { newUsers: onList });
		const refused = await timed('refused@example.com', { newUsers: onList });

		expect(listed).toEqual({ answer: { ok: true, email: 'known@example.com' }, after: 1500 });
		expect(refused).toEqual({ answer: { ok: true, email: 'refused@example.com' }, after: 1500 });
		expect(fake.callsTo(OTP)).toHaveLength(1);
		// The server says that no code went out, without the address.
		const warned = vi.mocked(console.warn).mock.calls.map((args) => args.join(' '));
		expect(warned).toEqual(['[supabase-auth] no code was sent: unknown (not reached)']);
	});

	test('with a list that fails, everyone is asked to try again, at once', async () => {
		const gone = () => {
			throw new Error('the list is gone');
		};

		const listed = await timed('known@example.com', { newUsers: gone });
		const refused = await timed('refused@example.com', { newUsers: gone });

		expect(listed.answer).toEqual({ ok: false, error: 'tryAgain', email: 'known@example.com' });
		expect(refused.answer).toEqual({ ok: false, error: 'tryAgain', email: 'refused@example.com' });
		expect(Math.max(listed.after, refused.after)).toBeLessThan(100);
		expect(fake.callsTo(OTP)).toEqual([]);
	});

	test("with 'invited' every address reaches Supabase, and an outage asks them all to try again, as before", async () => {
		fake.state.otp.set('known@example.com', 'unreachable');
		fake.state.otp.set('unknown@example.com', 'unreachable');

		const known = await timed('known@example.com', { newUsers: 'invited' });
		const unknown = await timed('unknown@example.com', { newUsers: 'invited' });

		expect(known.answer).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(unknown.answer).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(unknown.after).toBe(known.after);
	});

	test.each(['rateLimited', 'projectLimit', 'notAuthorized', 'serverError'] as const)(
		'a code Supabase did not send (%s) is answered at that time too',
		async (behaviour) => {
			fake.state.otp.set('known@example.com', behaviour);
			fake.state.slow.set(OTP, 90);

			const { answer, after } = await timed('known@example.com', { newUsers: 'invited' });

			expect(answer).toEqual({ ok: true, email: 'known@example.com' });
			expect(after).toBe(1500);
		}
	);

	test('the app sets the time', async () => {
		const long = await timed('known@example.com', { newUsers: 'invited', answerAfter: 3000 });
		const longToo = await timed('unknown@example.com', { newUsers: 'invited', answerAfter: 3000 });
		const none = await timed('refused@example.com', { newUsers: onList, answerAfter: 0 });

		expect(long.after).toBe(3000);
		expect(longToo.after).toBe(3000);
		expect(none.after).toBeLessThan(100);
	});

	test('a time that is no time is the default, never no wait at all', async () => {
		for (const answerAfter of [Number.NaN, -1, Infinity, '0' as unknown as number]) {
			const { after } = await timed('refused@example.com', { newUsers: onList, answerAfter });

			expect(after, String(answerAfter)).toBe(1500);
		}
	});

	test("with 'all' everyone gets a code and nothing is held back", async () => {
		const known = await timed('known@example.com', { newUsers: 'all' });
		const fresh = await timed('new@example.com', { newUsers: 'all', answerAfter: 3000 });

		expect(known.answer).toEqual({ ok: true, email: 'known@example.com' });
		expect(known.after).toBeGreaterThanOrEqual(400);
		expect(known.after).toBeLessThan(600);
		expect(fresh.after).toBeLessThan(600);
	});

	test('in dev, writing the code in the log does not show in the time', async () => {
		setDev(true);
		vi.spyOn(console, 'log').mockImplementation(() => {});
		// Replacing the code is one more request, made only for an address that got one.
		fake.state.slow.set(LINK, 300);
		const handle = makeHandle({ url: LOCAL });

		const known = await timed('known@example.com', { newUsers: 'invited' }, handle);
		const unknown = await timed('unknown@example.com', { newUsers: 'invited' }, handle);
		const refused = await timed('refused@example.com', { newUsers: onList }, handle);

		expect(vi.mocked(console.log).mock.calls.join(' ')).toContain('known@example.com');
		const replaced = fake.callsTo(LINK).map((call) => (call.body as { email: string }).email);
		expect([...new Set(replaced)]).toEqual(['known@example.com']);
		expect([known.after, unknown.after, refused.after]).toEqual([1500, 1500, 1500]);
	});

	test('the wait is counted from when the form was sent, not added to the work', async () => {
		fake.state.slow.set(OTP, 1499);

		expect((await timed('known@example.com', { newUsers: 'invited' })).after).toBe(1500);
	});

	test('an answer that tells nothing of accounts is not held back', async () => {
		const invalid = await timed('not-an-address', { newUsers: 'invited' });
		fake.state.lockRpc = 'unreachable';
		const noLock = await timed('known@example.com', { newUsers: 'invited' });
		fake.state.lockRpc = 'ok';
		fake.lock.set('known@example.com', { attempts: 5, lockedUntil: Date.now() + 600_000, lastAttemptAt: Date.now() });
		const locked = await timed('known@example.com', { newUsers: 'invited' });

		expect(invalid.answer).toMatchObject({ ok: false, error: 'invalidEmail' });
		expect(noLock.answer).toMatchObject({ ok: false, error: 'tryAgain' });
		expect(locked.answer).toMatchObject({ ok: false, error: 'locked' });
		for (const { after } of [invalid, noLock, locked]) expect(after).toBeLessThan(100);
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
		const done = await verify(
			'new@example.com',
			code ?? '',
			{ afterLogin: '/app' },
			{ handle: makeHandle({ url: LOCAL }) }
		);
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
