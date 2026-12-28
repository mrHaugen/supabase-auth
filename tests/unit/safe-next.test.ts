import { describe, expect, test } from 'vitest';
import { safeNext } from '../../src/index.ts';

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
