import { createChunks, stringToBase64URL } from '@supabase/ssr';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { authUnavailable, isSignedInHint, optionalUser, protect, requireUser } from '../../src/index.ts';
import { load } from '../../src/layout-server.ts';
import { makeHandle, request, sequence } from './helpers/app.ts';
import { COOKIE_NAME, createFakeSupabase, type FakeSupabase, type FakeUser } from './helpers/fake-supabase.ts';
import { withEvent } from './stubs/app-server.ts';

// An outage is not a sign-out. When Supabase cannot say who a request is
// (the network, a 5xx, a rate limit), the browser keeps its session, nobody
// is let in on a token that was not verified, and the answer is 503.

type Cookie = { name: string; value: string };

let fake: FakeSupabase;
let user: FakeUser;

beforeEach(async () => {
	fake = await createFakeSupabase();
	user = fake.addUser('kari@example.com');
	// auth-js waits between its tries: the clock is the test's.
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => vi.useRealTimers());

/** Lets the time pass until the request is answered, and tells how long that took. */
async function answered<T>(pending: Promise<T>): Promise<T & { waited: number }> {
	const started = Date.now();
	let done = false;
	const settled = pending.finally(() => (done = true));
	settled.catch(() => {});
	while (!done) {
		await vi.advanceTimersByTimeAsync(50);
		await new Promise((resolve) => setImmediate(resolve));
		if (Date.now() - started > 120_000) throw new Error('the request was not answered in two minutes');
	}
	return { ...(await settled), waited: Date.now() - started };
}

/** The cookies of a session whose access token ran out `ago` seconds ago; its refresh token works. */
async function expired(ago = 3600): Promise<Cookie[]> {
	const exp = Math.floor(Date.now() / 1000) - ago;
	const old = await fake.sessionFor(user, { iat: exp - 3600, exp });
	return [...fake.cookiesFor({ ...old, expires_at: exp }), { name: 'signed_in', value: '1' }];
}

const handle = () => makeHandle({ siteHint: {} });
const guarded = () => sequence(handle(), protect({ groups: ['(app)'] }));
const PAGE = { url: 'https://app.test/app/orders?page=2', routeId: '/(app)/app/orders' };
const status = (thrown: unknown) =>
	isHttpError(thrown) ? thrown.status : isRedirect(thrown) ? thrown.location : thrown;
const depends = () => {};

describe.each([
	['cannot be reached', 'unreachable'],
	['answers 503', 'serverError'],
	['answers 429', 'rateLimited']
] as const)('a token must be refreshed and Supabase %s', (_name, outage) => {
	let cookies: Cookie[];
	beforeEach(async () => {
		cookies = await expired();
		fake.state.token = outage;
	});

	test('a page in a protected group is answered 503, not sent to login', async () => {
		let reached = false;
		const { thrown, auth } = await answered(request(guarded(), { ...PAGE, cookies }, () => (reached = true)));

		expect(status(thrown)).toBe(503);
		expect(reached).toBe(false);
		expect(auth).toBeNull();
	});

	test('requireUser answers 503, on a page and in a remote call', async () => {
		const page = await answered(request(handle(), { ...PAGE, cookies }, () => requireUser()));
		const body = { type: 'error', error: { status: 503, message: 'Service Unavailable' } };
		const remote = await answered(
			request(
				handle(),
				{ isRemoteRequest: true, cookies },
				() => requireUser(),
				() => Response.json(body)
			)
		);

		expect(status(page.thrown)).toBe(503);
		expect(status(remote.thrown)).toBe(503);
		// SvelteKit answers a failed remote call 200 with the error in the body: the status says it too.
		expect(remote.response?.status).toBe(503);
		expect(await remote.response?.json()).toEqual(body);
	});

	test('optionalUser gives null and the layout shows nobody: the unverified token is trusted by no one', async () => {
		const { result, thrown, auth, response } = await answered(
			request(handle(), { url: 'https://app.test/', routeId: '/', cookies }, () => ({
				user: optionalUser(),
				data: load({ depends })
			}))
		);

		expect(thrown).toBeUndefined();
		expect(result).toEqual({ user: null, data: { user: null } });
		expect(auth).toBeNull();
		expect(response?.status).toBe(200);
	});

	test('the app is told that Supabase cannot say, where optionalUser gives null: a load, an endpoint, a remote call', async () => {
		const ask = () => ({ user: optionalUser(), unavailable: authUnavailable() });

		const page = await answered(request(handle(), { url: 'https://app.test/', routeId: '/', cookies }, ask));
		const endpoint = await answered(
			request(handle(), { url: 'https://app.test/api/me', routeId: '/api/me', cookies }, ask)
		);
		const remote = await answered(request(handle(), { isRemoteRequest: true, cookies }, ask));

		for (const { result, thrown } of [page, endpoint, remote]) {
			expect(thrown).toBeUndefined();
			expect(result).toEqual({ user: null, unavailable: true });
		}
	});

	test('the app is told in a hook of its own after supabaseAuth(), before any page is asked for', async () => {
		const seen: boolean[] = [];
		// SvelteKit knows the request in a hook, as in a load.
		const own = sequence(handle(), ({ event, resolve }) =>
			withEvent(event, () => {
				seen.push(authUnavailable());
				return resolve(event);
			})
		);

		await answered(request(own, { ...PAGE, cookies }));

		expect(seen).toEqual([true]);
	});

	test('the browser keeps its session and the hint for the website', async () => {
		const { written, event, jar, response } = await answered(request(guarded(), { url: 'https://app.test/', cookies }));

		expect(written).toEqual([]);
		expect(isSignedInHint(event.cookies)).toBe(true);
		expect([...jar].map(([name, value]) => ({ name, value }))).toEqual(cookies);
		// Nothing was set, so nothing is said about caching either.
		expect(response?.headers.get('cache-control')).toBeNull();
	});

	test('the next request, when Supabase is back, is signed in with the same cookies', async () => {
		const down = await answered(request(guarded(), { ...PAGE, cookies }));
		fake.state.token = 'ok';

		const back = await answered(request(guarded(), { ...PAGE, cookies }, () => requireUser()));

		expect(status(down.thrown)).toBe(503);
		expect(back.thrown).toBeUndefined();
		expect(back.result).toMatchObject({ userId: user.id, email: 'kari@example.com' });
		// The session was refreshed, and the browser is given the new one.
		expect(back.written.some(({ name, value }) => name.startsWith(COOKIE_NAME) && value !== '')).toBe(true);
	});

	test('a request does not wait as long as auth-js would go on trying', async () => {
		const { waited, thrown } = await answered(request(guarded(), { ...PAGE, cookies }));

		expect(status(thrown)).toBe(503);
		expect(waited).toBeLessThan(5000);
	});
});

describe('an outage is told apart from a refusal', () => {
	test('a refresh token Supabase refuses is still a sign-out: to login, cookies and hint gone', async () => {
		const [session, hint] = [(await expired()).slice(0, -1), { name: 'signed_in', value: '1' }];
		const stored = JSON.parse(
			Buffer.from(
				session
					.map((c) => c.value)
					.join('')
					.slice(7),
				'base64url'
			).toString()
		);
		const cookies = [...fake.cookiesFor({ ...stored, refresh_token: 'used-up' }), hint];

		const { thrown, written, jar } = await answered(request(guarded(), { ...PAGE, cookies }));

		expect(status(thrown)).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
		expect(written.filter(({ name }) => name.startsWith('sb-')).every(({ options }) => options.maxAge === 0)).toBe(
			true
		);
		expect([...jar.keys()]).toEqual([]);
	});

	test('nobody signed in, a session that was refused and a signed-in user are no outage', async () => {
		fake.state.token = 'unreachable';
		const ask = () => ({ user: optionalUser()?.email ?? null, unavailable: authUnavailable() });
		const valid = fake.cookiesFor(await fake.sessionFor(user));
		const garbled = [{ name: COOKIE_NAME, value: 'base64-bm90IGEgc2Vzc2lvbg' }];

		const visitor = await answered(request(handle(), {}, ask));
		const signedIn = await answered(request(handle(), { cookies: valid }, ask));
		const noSession = await answered(request(handle(), { cookies: garbled }, ask));
		fake.state.token = 'ok';
		const stored = await fake.sessionFor(user, { exp: Math.floor(Date.now() / 1000) - 60 });
		const refused = await answered(
			request(handle(), { cookies: fake.cookiesFor({ ...stored, expires_at: 1, refresh_token: 'used-up' }) }, ask)
		);

		expect(visitor.result).toEqual({ user: null, unavailable: false });
		expect(signedIn.result).toEqual({ user: 'kari@example.com', unavailable: false });
		expect(noSession.result).toEqual({ user: null, unavailable: false });
		expect(refused.result).toEqual({ user: null, unavailable: false });
	});

	test('without the hook it stops instead of guessing', () => {
		expect(() => withEvent({ locals: {} }, () => authUnavailable())).toThrow(/supabaseAuth\(\) has not run/);
	});

	test('a short failure of the network is ridden out: the request is signed in', async () => {
		const cookies = await expired();
		fake.state.tokenBlips = 2;

		const { thrown, result } = await answered(request(guarded(), { ...PAGE, cookies }, () => requireUser()));

		expect(thrown).toBeUndefined();
		expect(result).toMatchObject({ userId: user.id });
		expect(fake.callsTo('/auth/v1/token')).toHaveLength(3);
	});

	test('a token that is still valid is trusted when its early refresh fails', async () => {
		// auth-js refreshes a token in its last 90 seconds. That token is verified, and good.
		const exp = Math.floor(Date.now() / 1000) + 30;
		const session = await fake.sessionFor(user, { iat: exp - 3600, exp });
		const cookies = fake.cookiesFor({ ...session, expires_at: exp });
		fake.state.token = 'unreachable';

		const { thrown, result, written } = await answered(request(guarded(), { ...PAGE, cookies }, () => requireUser()));

		expect(fake.callsTo('/auth/v1/token').length).toBeGreaterThan(0);
		expect(thrown).toBeUndefined();
		expect(result).toMatchObject({ userId: user.id });
		expect(written).toEqual([]);
	});

	test('a valid token whose signing keys cannot be fetched is an outage too', async () => {
		// Another project: its keys are not among those supabase-js already holds.
		const url = 'https://elsewhere.supabase.test';
		const session = await fake.sessionFor(user);
		const cookies = createChunks('sb-elsewhere-auth-token', 'base64-' + stringToBase64URL(JSON.stringify(session)));
		const elsewhere = sequence(makeHandle({ url }), protect({ groups: ['(app)'] }));
		fake.state.jwks = 'unreachable';

		const down = await answered(request(elsewhere, { ...PAGE, cookies }));
		fake.state.jwks = 'ok';
		const back = await answered(request(elsewhere, { ...PAGE, cookies }, () => requireUser()));

		expect(status(down.thrown)).toBe(503);
		expect(down.written).toEqual([]);
		expect(back.result).toMatchObject({ userId: user.id });
	});

	test('a visitor without a session is sent to login while Supabase is down, as always', async () => {
		fake.state.token = 'unreachable';
		fake.state.jwks = 'unreachable';

		const { thrown } = await answered(request(guarded(), PAGE));

		expect(status(thrown)).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
		expect(fake.fetchMock).not.toHaveBeenCalled();
	});
});
