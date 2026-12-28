import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { isSignedInHint } from '../../src/index.ts';
import { makeHandle, request } from './helpers/app.ts';
import { createCookies } from './helpers/fake-event.ts';
import { COOKIE_NAME, createFakeSupabase, type FakeSupabase } from './helpers/fake-supabase.ts';
import { verify } from './helpers/login.ts';
import { setDev } from './stubs/app-env.ts';

// Requirement 10: how the session cookies are set, and what the hint cookie is.

let fake: FakeSupabase;
beforeEach(async () => {
	fake = await createFakeSupabase();
	fake.addUser('kari@example.com');
	fake.codes.set('kari@example.com', '123456');
});
afterEach(() => setDev(false));

const session = <Cookie extends { name: string }>(written: Cookie[]) =>
	written.filter(({ name }) => name === COOKIE_NAME || name.startsWith(`${COOKIE_NAME}.`));

/** A session whose access token has run out, with a refresh token that works. */
async function expiredSession() {
	const user = fake.users.get('kari@example.com')!;
	const past = Math.floor(Date.now() / 1000) - 7200;
	const old = await fake.sessionFor(user, { iat: past, exp: past + 3600 });
	return fake.cookiesFor({ ...old, expires_at: past + 3600 });
}

describe('10. the session cookies', () => {
	test('without a browser client they are httpOnly, secure, lax and host-only', async () => {
		const { written, redirectedTo } = await verify('kari@example.com', '123456');

		expect(redirectedTo).toBe('/app');
		expect(session(written).length).toBeGreaterThan(0);
		for (const cookie of session(written)) {
			expect(cookie.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
			expect(cookie.options.domain).toBeUndefined();
			expect(cookie.options.maxAge).toBeGreaterThan(0);
		}
	});

	test('a refreshed session is written the same way', async () => {
		const { written, auth } = await request(makeHandle(), { cookies: await expiredSession() });

		expect(auth?.email).toBe('kari@example.com');
		expect(session(written).length).toBeGreaterThan(0);
		for (const cookie of session(written)) {
			expect(cookie.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
			expect(cookie.options.domain).toBeUndefined();
		}
	});

	test('in dev they are not marked secure, so they work on http://localhost', async () => {
		setDev(true);

		const { written } = await verify('kari@example.com', '123456');

		for (const cookie of session(written)) {
			expect(cookie.options).toMatchObject({ httpOnly: true, secure: false, sameSite: 'lax' });
		}
	});

	test('with a browser client the browser can read them', async () => {
		const { written } = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app' },
			{
				handle: makeHandle({ browserClient: true })
			}
		);

		expect(session(written).length).toBeGreaterThan(0);
		for (const cookie of session(written)) {
			expect(cookie.options).toMatchObject({ httpOnly: false, secure: true, sameSite: 'lax', path: '/' });
			expect(cookie.options.domain).toBeUndefined();
		}
	});

	test('the site hint is signed_in=1 on the domain the app names, with no token in it', async () => {
		const { written } = await verify(
			'kari@example.com',
			'123456',
			{ afterLogin: '/app' },
			{
				handle: makeHandle({ siteHint: { domain: '.example.com' } })
			}
		);
		const hint = written.filter(({ name }) => name === 'signed_in');

		expect(hint).toHaveLength(1);
		expect(hint[0]?.value).toBe('1');
		expect(hint[0]?.options).toMatchObject({
			domain: '.example.com',
			path: '/',
			sameSite: 'lax',
			secure: true,
			httpOnly: false
		});
	});

	test('without siteHint no hint cookie is set', async () => {
		const { written } = await verify('kari@example.com', '123456');

		expect(written.filter(({ name }) => name === 'signed_in')).toEqual([]);
	});

	test('the hint alone signs nobody in', async () => {
		const { auth, event } = await request(makeHandle({ siteHint: {} }), {
			cookies: [{ name: 'signed_in', value: '1' }]
		});

		expect(isSignedInHint(event.cookies)).toBe(false); // the hook removed the stale hint
		expect(auth).toBeNull();
	});

	test('isSignedInHint reads the hint and nothing else', () => {
		expect(isSignedInHint(createCookies([{ name: 'signed_in', value: '1' }]).cookies)).toBe(true);
		expect(isSignedInHint(createCookies([{ name: 'signed_in', value: 'yes' }]).cookies)).toBe(false);
		expect(isSignedInHint(createCookies([{ name: COOKIE_NAME, value: 'x' }]).cookies)).toBe(false);
	});
});

describe('a response that sets a session cookie is not for a shared cache', () => {
	test('a refreshed session makes the response private and not stored', async () => {
		const { response } = await request(
			makeHandle(),
			{ cookies: await expiredSession() },
			undefined,
			() => new Response('page', { headers: { 'cache-control': 'public, max-age=600' } })
		);

		expect(response?.headers.get('cache-control')).toBe('private, no-store');
	});

	test('a response whose headers cannot be changed is replaced by one that says so', async () => {
		const { response } = await request(makeHandle(), { cookies: await expiredSession() }, undefined, () =>
			Response.redirect('https://app.test/elsewhere', 302)
		);

		expect(response?.status).toBe(302);
		expect(response?.headers.get('location')).toBe('https://app.test/elsewhere');
		expect(response?.headers.get('cache-control')).toBe('private, no-store');
	});

	test('a request that changes no session cookie leaves the caching alone', async () => {
		const user = fake.users.get('kari@example.com')!;
		const cookies = fake.cookiesFor(await fake.sessionFor(user));

		const { response, written } = await request(
			makeHandle(),
			{ cookies },
			undefined,
			() => new Response('page', { headers: { 'cache-control': 'public, max-age=600' } })
		);

		expect(written).toEqual([]);
		expect(response?.headers.get('cache-control')).toBe('public, max-age=600');
	});
});
