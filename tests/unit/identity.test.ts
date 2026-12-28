import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { makeHandle, request } from './helpers/app.ts';
import { createFakeSupabase, type FakeSupabase } from './helpers/fake-supabase.ts';

// Requirement 1: who the request is comes from the token's signature
// (getClaims), never from what the cookie says about the user.

let fake: FakeSupabase;
beforeEach(async () => {
	fake = await createFakeSupabase();
});

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('1. identity from the signature', () => {
	test('a signed-in request gets its identity from the verified claims', async () => {
		const user = fake.addUser('kari@example.com');
		const session = await fake.sessionFor(user);

		const { auth, event } = await request(makeHandle(), { cookies: fake.cookiesFor(session) });

		expect(auth).toEqual({
			userId: user.id,
			email: 'kari@example.com',
			signedInAt: expect.any(Date),
			signedInWith: 'otp',
			isAnonymous: false
		});
		expect((event.locals as { supabase: unknown }).supabase).toBeDefined();
	});

	test('what the cookie says about the user is never used', async () => {
		const user = fake.addUser('kari@example.com');
		const session = await fake.sessionFor(user);
		const changed = {
			...session,
			user: { ...session.user, id: 'chosen-by-the-attacker', email: 'admin@example.com' }
		};

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(changed) });

		expect(auth?.userId).toBe(user.id);
		expect(auth?.email).toBe('kari@example.com');
	});

	test('a token signed with another key is not signed in', async () => {
		const victim = fake.addUser('victim@example.com');
		const session = await fake.sessionFor(victim);
		const forged = { ...session, access_token: await fake.forgedToken(fake.claimsFor(victim)) };

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(forged) });

		expect(auth).toBeNull();
	});

	test('a token with a changed payload is not signed in', async () => {
		const attacker = fake.addUser('attacker@example.com');
		const victim = fake.addUser('victim@example.com');
		const session = await fake.sessionFor(attacker);
		const [head, , signature] = session.access_token.split('.');
		const changed = {
			...session,
			access_token: `${head}.${b64url(fake.claimsFor(victim))}.${signature}`
		};

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(changed) });

		expect(auth).toBeNull();
	});

	test.each([
		['without a signature algorithm', { alg: 'none', kid: 'test-key', typ: 'JWT' }],
		['without a signature algorithm or key', { alg: 'none', typ: 'JWT' }],
		['with a shared-secret algorithm', { alg: 'HS256', typ: 'JWT' }]
	])('a token %s is not signed in', async (_name, header) => {
		const victim = fake.addUser('victim@example.com');
		const session = await fake.sessionFor(victim);
		const unsigned = {
			...session,
			access_token: `${b64url(header)}.${b64url(fake.claimsFor(victim))}.${b64url('x')}`
		};

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(unsigned) });

		expect(auth).toBeNull();
	});

	test('a signed token without a subject is not signed in', async () => {
		const user = fake.addUser('kari@example.com');
		const session = await fake.sessionFor(user);
		const noSubject = {
			...session,
			access_token: await fake.token(fake.claimsFor(user, { sub: '' }))
		};

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(noSubject) });

		expect(auth).toBeNull();
	});

	test('an expired token that cannot be refreshed is not signed in', async () => {
		const user = fake.addUser('kari@example.com');
		const past = Math.floor(Date.now() / 1000) - 7200;
		const session = await fake.sessionFor(user, { iat: past, exp: past + 3600 });
		const expired = { ...session, expires_at: past + 3600, refresh_token: 'made-up' };

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(expired) });

		expect(auth).toBeNull();
	});

	test('a cookie that is not a session is not signed in', async () => {
		const { auth } = await request(makeHandle(), {
			cookies: [{ name: 'sb-project-auth-token', value: 'base64-bm90IGpzb24' }]
		});

		expect(auth).toBeNull();
	});

	test('without a session cookie nobody is signed in and Supabase is not asked', async () => {
		const { auth } = await request(makeHandle(), { cookies: [{ name: 'theme', value: 'dark' }] });

		expect(auth).toBeNull();
		expect(fake.fetchMock).not.toHaveBeenCalled();
	});

	test('the anonymous flag and the sign-in method come from the claims', async () => {
		const user = fake.addUser(null, { isAnonymous: true });
		const session = await fake.sessionFor(user);

		const { auth } = await request(makeHandle(), { cookies: fake.cookiesFor(session) });

		expect(auth).toMatchObject({ userId: user.id, email: null, isAnonymous: true, signedInWith: 'anonymous' });
	});

	test('the package never reads the unverified session or asks for the user', () => {
		const sources = readdirSync(new URL('../../src', import.meta.url), { recursive: true })
			.map(String)
			.filter((file) => file.endsWith('.ts'));
		expect(sources.length).toBeGreaterThan(5);
		for (const file of sources) {
			const code = readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');
			expect(code, file).not.toMatch(/getSession\s*\(/);
			expect(code, file).not.toMatch(/getUser\s*\(/);
			expect(code, file).not.toMatch(/session\??\.user|data\??\.user/);
		}
	});
});
