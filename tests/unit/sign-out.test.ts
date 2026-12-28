import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { signOut } from '../../src/index.ts';
import { makeHandle, request } from './helpers/app.ts';
import { COOKIE_NAME, createFakeSupabase, type FakeSupabase } from './helpers/fake-supabase.ts';

// Requirement 7: sign-out ends the session at Supabase and deletes every
// `sb-` cookie, also when Supabase does not answer, and never on a GET.

let fake: FakeSupabase;
let cookies: { name: string; value: string }[];

beforeEach(async () => {
	fake = await createFakeSupabase();
	const session = await fake.sessionFor(fake.addUser('kari@example.com'));
	cookies = [
		// A long session is split over several cookies.
		{
			name: `${COOKIE_NAME}.0`,
			value: fake
				.cookiesFor(session)
				.map((c) => c.value)
				.join('')
		},
		{ name: `${COOKIE_NAME}.1`, value: '' },
		{ name: `${COOKIE_NAME}-code-verifier`, value: 'left-over' },
		{ name: 'sb-otherproject-auth-token', value: 'left-over' },
		{ name: 'signed_in', value: '1' },
		{ name: 'theme', value: 'dark' }
	];
});
afterEach(() => vi.useRealTimers());

const out = (method: string, handle = makeHandle({ siteHint: {} })) =>
	request(handle, { url: 'https://app.test/app', method, cookies }, () => signOut({ to: '/bye' })());

describe('7. sign-out cleans up', () => {
	test('it ends the session at Supabase, deletes every sb- cookie and leaves', async () => {
		const { thrown, jar, written } = await out('POST');

		expect(isRedirect(thrown) && thrown.status).toBe(303);
		expect(isRedirect(thrown) && thrown.location).toBe('/bye');
		expect(fake.callsTo('/auth/v1/logout')).toHaveLength(1);
		expect([...jar.keys()].sort()).toEqual(['theme']);
		for (const name of [`${COOKIE_NAME}.0`, `${COOKIE_NAME}.1`, `${COOKIE_NAME}-code-verifier`]) {
			expect(
				written.some((cookie) => cookie.name === name && cookie.options.maxAge === 0),
				name
			).toBe(true);
		}
	});

	test('the cookies are deleted where they were set: path / and no domain', async () => {
		const { written } = await out('POST');

		for (const cookie of written.filter(({ name }) => name.startsWith('sb-'))) {
			expect(cookie.options.path, cookie.name).toBe('/');
			expect(cookie.options.domain, cookie.name).toBeUndefined();
		}
	});

	test("only this session is ended, not the user's other devices", async () => {
		await out('POST');

		const [call] = fake.fetchMock.mock.calls.filter(([input]) => String(input).includes('/logout'));
		expect(String(call?.[0])).toContain('scope=local');
	});

	test.each(['unreachable', 'hang'] as const)(
		'when Supabase does not answer (%s) the cookies are deleted all the same',
		async (behaviour) => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
			fake.state.logout = behaviour;

			let settled = false;
			const pending = out('POST').finally(() => (settled = true));
			while (!settled) {
				await vi.advanceTimersByTimeAsync(1000);
				await new Promise((resolve) => setImmediate(resolve));
			}
			const { thrown, jar } = await pending;

			expect(isRedirect(thrown) && thrown.location).toBe('/bye');
			expect([...jar.keys()].sort()).toEqual(['theme']);
		}
	);

	test.each(['GET', 'HEAD'])('a %s cannot sign anyone out', async (method) => {
		const { thrown, jar, written } = await out(method);

		expect(isHttpError(thrown, 405)).toBe(true);
		expect(fake.callsTo('/auth/v1/logout')).toEqual([]);
		expect(written).toEqual([]);
		expect(jar.size).toBe(cookies.length);
	});

	test('the default page after sign-out is /', async () => {
		const { thrown } = await request(makeHandle(), { method: 'POST', cookies }, () => signOut()());

		expect(isRedirect(thrown) && thrown.location).toBe('/');
	});
});
