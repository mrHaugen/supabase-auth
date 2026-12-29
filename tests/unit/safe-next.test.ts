import { describe, expect, test, vi } from 'vitest';
import { safeNext } from '../../src/index.ts';
import { makeHandle, request } from './helpers/app.ts';

// Requirement 4: `next` is a path on the same site, read the way a browser
// reads it. Anything else gives the default page.

const DEFAULT = '/app';
const next = (value: string | null | undefined) => safeNext(value, { fallback: DEFAULT });

describe('4. safe return', () => {
	test.each([
		['/app/orders', '/app/orders'],
		['/app/orders?page=2&sort=name', '/app/orders?page=2&sort=name'],
		['/app/orders#row-7', '/app/orders#row-7'],
		['/', '/'],
		['/a/b/../c', '/a/c'],
		['/a/../logout', '/logout'],
		['/app/%2F%2Fevil.example', '/app/%2F%2Fevil.example']
	])('accepts the path %j as %j', (value, expected) => {
		expect(next(value)).toBe(expected);
	});

	test.each([
		['nothing', null],
		['undefined', undefined],
		['an empty value', ''],
		['an absolute address', 'https://evil.example/'],
		['an address without a scheme', '//evil.example'],
		['three slashes', '///evil.example'],
		['a backslash after the slash', '/\\evil.example'],
		['a backslash later on', '/a\\..\\..\\evil.example'],
		['a relative path', 'app/orders'],
		['a scheme without slashes', 'javascript:alert(1)'],
		['a data address', 'data:text/html,hi'],
		['a tab between the slashes', '/\t/evil.example'],
		['a newline between the slashes', '/\n/evil.example'],
		['a carriage return between the slashes', '/\r/evil.example'],
		['a tab before a backslash', '/\t\\evil.example'],
		['a space first', ' //evil.example'],
		['a control character first', '\u0001//evil.example'],
		['a control character inside', '/app\u0000/orders'],
		['two slashes after normalising', '/a/..//evil.example'],
		['two slashes after a dot', '/.//evil.example'],
		['two slashes after two dots', '/..//evil.example'],
		['a user and a host', '//user@evil.example/'],
		['a very long path', '/' + 'a'.repeat(3000)]
	])('refuses %s', (_name, value) => {
		expect(next(value)).toBe(DEFAULT);
	});

	test('never returns something a browser would take off the site', () => {
		const tricky = [
			'/a/..//evil.example',
			'/\t/evil.example',
			'/%09/evil.example',
			'/./\\evil.example',
			'/a/%2e%2e//evil.example',
			'//evil.example/%2e%2e',
			'/\\/evil.example',
			'/app/../..//evil.example/'
		];
		for (const value of tricky) {
			const result = next(value);
			expect(new URL(result, 'https://app.test').origin, value).toBe('https://app.test');
			expect(result.startsWith('//'), value).toBe(false);
		}
	});

	test.each(['/login', '/login/', '/login?next=%2Fapp', '/login/code', '/a/../login', '/%6Cogin', '/login#x'])(
		'never returns to the login page: %j',
		(value) => {
			expect(next(value)).toBe(DEFAULT);
		}
	);

	test('the login page can have another path', () => {
		expect(safeNext('/sign-in', { fallback: DEFAULT, loginPath: '/sign-in' })).toBe(DEFAULT);
		expect(safeNext('/login', { fallback: DEFAULT, loginPath: '/sign-in' })).toBe('/login');
		expect(safeNext('/logging', { fallback: DEFAULT })).toBe('/logging');
	});

	test('the default page is / when the app names none', () => {
		expect(safeNext('https://evil.example')).toBe('/');
	});
});

// Some paths on the site are no place to land after a sign-in, such as an
// endpoint that redirects to another site. The app names the paths it allows
// once, on the hook, and everything that reads a `next` follows it.
describe('the app limits where `next` may lead', () => {
	const REFUSED = ['/login', 'https://evil.example/', '//evil.example', '/\\evil.example', '/a/..//evil.example', ''];
	const notOAuth = (path: string) => !path.startsWith('/oauth/');

	/** `safeNext` as the app calls it in a request the hook ran for. */
	async function inApp(value: string | null, allowNext: unknown = notOAuth): Promise<string> {
		const handle = makeHandle({ allowNext: allowNext as (path: string) => boolean });
		const outcome = await request(handle, {}, () => safeNext(value, { fallback: DEFAULT }));
		if (outcome.thrown) throw outcome.thrown;
		return outcome.result!;
	}

	test('a path the app does not allow gives the default page, the others are taken as before', async () => {
		expect(await inApp('/oauth/authorize?client_id=x&redirect_uri=https%3A%2F%2Fevil.example')).toBe(DEFAULT);
		expect(await inApp('/app/orders?page=2#row-7')).toBe('/app/orders?page=2#row-7');
		expect(await inApp('/')).toBe('/');
	});

	test.each([
		'/oauth/authorize',
		'/oauth/authorize/',
		'/oauth/authorize?x=1#y',
		'/a/../oauth/authorize',
		'/./oauth/authorize',
		'/%6Fauth/authorize',
		'/%6fauth/%61uthorize',
		'/\toauth/authorize',
		'/oauth/./authorize'
	])('the app is asked about the path as the site reads it: %j', async (value) => {
		const seen: string[] = [];

		const result = await inApp(value, (path: string) => (seen.push(path), notOAuth(path)));

		expect(result).toBe(DEFAULT);
		expect(seen).toEqual(['/oauth/authorize']);
	});

	test('it is asked about the path alone, without the query', async () => {
		const seen: string[] = [];

		await inApp('/app/orders/?next=/oauth/authorize#x', (path: string) => seen.push(path) > 0);
		await inApp('/', (path: string) => seen.push(path) > 0);

		expect(seen).toEqual(['/app/orders', '/']);
	});

	test('it only narrows: what safeNext refuses is refused without asking the app', async () => {
		const allowNext = vi.fn(() => true);

		for (const value of REFUSED) expect(await inApp(value, allowNext), value).toBe(DEFAULT);
		expect(await inApp(null, allowNext)).toBe(DEFAULT);
		expect(await inApp('/%E0%A4%A', allowNext)).toBe(DEFAULT);

		expect(allowNext).not.toHaveBeenCalled();
	});

	test.each([
		['nothing', () => undefined],
		['a word', () => 'yes'],
		['a number', () => 1],
		['a promise', async () => true],
		['no', () => false]
	])('only the answer true allows a path: %s refuses', async (_name, allowNext) => {
		expect(await inApp('/app/orders', allowNext)).toBe(DEFAULT);
	});

	test('a rule that fails refuses, and says so in the log', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		const result = await inApp('/app/orders', () => {
			throw Object.assign(new Error('no rule for kari@example.com in postgres://db.internal'), { code: 'ENOENT' });
		});

		expect(result).toBe(DEFAULT);
		// That it failed and what kind of error it was, never what the error said.
		expect(error.mock.calls.map((args) => args.join(' '))).toEqual(['[supabase-auth] allowNext failed: Error ENOENT']);
	});

	test('an app that names no rule, and code outside a request, get safeNext as it was', async () => {
		const handle = makeHandle();
		const outcome = await request(handle, {}, () => safeNext('/oauth/authorize', { fallback: DEFAULT }));

		expect(outcome.result).toBe('/oauth/authorize');
		expect(next('/oauth/authorize')).toBe('/oauth/authorize');
	});
});

// The app names its login page once, on the hook. `safeNext` reads it from the
// request, as it reads `allowNext`, so the page is never returned to.
describe('the login page is the one the app named on the hook', () => {
	async function inApp(value: string, options: Parameters<typeof safeNext>[1] = {}): Promise<string> {
		const handle = makeHandle({ loginPath: '/sign-in' });
		const outcome = await request(handle, {}, () => safeNext(value, { fallback: DEFAULT, ...options }));
		if (outcome.thrown) throw outcome.thrown;
		return outcome.result!;
	}

	test.each(['/sign-in', '/sign-in/', '/sign-in?next=/app', '/sign-in/code', '/a/../sign-in', '/%73ign-in'])(
		'%j is never returned to',
		async (value) => {
			expect(await inApp(value)).toBe(DEFAULT);
		}
	);

	test('/login is a page like any other in that app', async () => {
		expect(await inApp('/login')).toBe('/login');
		expect(await inApp('/sign-in-help')).toBe('/sign-in-help');
	});

	test('the option still wins when it is given', async () => {
		expect(await inApp('/sign-in', { loginPath: '/enter' })).toBe('/sign-in');
		expect(await inApp('/enter', { loginPath: '/enter' })).toBe(DEFAULT);
	});

	test('an app that names none, and code outside a request, have /login', async () => {
		const outcome = await request(makeHandle(), {}, () => safeNext('/login', { fallback: DEFAULT }));

		expect(outcome.result).toBe(DEFAULT);
		expect(next('/login')).toBe(DEFAULT);
		expect(next('/sign-in')).toBe('/sign-in');
	});
});
