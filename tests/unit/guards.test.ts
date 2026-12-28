import { isHttpError, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, test } from 'vitest';
import { authed, optionalUser, protect, requireUser } from '../../src/index.ts';
import { load } from '../../src/layout-server.ts';
import { makeHandle, request, sequence } from './helpers/app.ts';
import { withoutPage } from './helpers/fake-event.ts';
import { createFakeSupabase, type FakeSupabase } from './helpers/fake-supabase.ts';
import { withEvent } from './stubs/app-server.ts';

// Requirement 3 (sign-in before data) and 9 (anonymous users are refused
// unless the app says otherwise).

let fake: FakeSupabase;
let signedIn: { name: string; value: string }[];
let anonymous: { name: string; value: string }[];
let userId: string;

beforeEach(async () => {
	fake = await createFakeSupabase();
	const user = fake.addUser('kari@example.com');
	userId = user.id;
	signedIn = fake.cookiesFor(await fake.sessionFor(user));
	anonymous = fake.cookiesFor(await fake.sessionFor(fake.addUser(null, { isAnonymous: true })));
});

const guarded = (options: Parameters<typeof protect>[0] = { groups: ['(app)'] }) =>
	sequence(makeHandle(), protect(options));

const location = (thrown: unknown) => (isRedirect(thrown) ? thrown.location : null);

describe('3. sign-in before data: protect', () => {
	test('a page in a protected group sends a visitor to the login page and back', async () => {
		let reached = false;
		const { thrown } = await request(
			guarded(),
			{ url: 'https://app.test/app/orders?page=2', routeId: '/(app)/app/orders' },
			() => (reached = true)
		);

		expect(isRedirect(thrown) && thrown.status).toBe(303);
		expect(location(thrown)).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
		expect(reached).toBe(false);
	});

	test('the data of a protected page is refused the same way', async () => {
		const { thrown } = await request(guarded(), {
			url: 'https://app.test/app/orders',
			routeId: '/(app)/app/orders',
			isDataRequest: true
		});

		expect(location(thrown)).toBe('/login?next=%2Fapp%2Forders');
	});

	test('a signed-in user gets the page', async () => {
		const { response, thrown } = await request(guarded(), {
			url: 'https://app.test/app/orders',
			routeId: '/(app)/app/orders',
			cookies: signedIn
		});

		expect(thrown).toBeUndefined();
		expect(response?.status).toBe(200);
	});

	test.each([
		['a public page', '/'],
		['the login page', '/login'],
		['a page whose name only resembles the group', '/app/(application)/x'],
		['a page that does not exist', null]
	])('%s is left alone', async (_name, routeId) => {
		const { response, thrown } = await request(guarded(), { routeId });

		expect(thrown).toBeUndefined();
		expect(response?.status).toBe(200);
	});

	test('the mark of a form post is not carried back', async () => {
		const { thrown } = await request(guarded(), {
			url: 'https://app.test/app/orders?page=2&/remote=abc/save',
			method: 'POST',
			routeId: '/(app)/app/orders'
		});

		expect(location(thrown)).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
	});

	test('the login page can have another path', async () => {
		const handle = sequence(makeHandle({ loginPath: '/sign-in' }), protect({ groups: ['(app)'] }));
		const { thrown } = await request(handle, {
			url: 'https://app.test/app',
			routeId: '/(app)/app'
		});

		expect(location(thrown)).toBe('/sign-in?next=%2Fapp');
	});

	test('a page the app does not allow as `next` sends a visitor to the login page, and not back', async () => {
		const handle = sequence(
			makeHandle({ allowNext: (path) => !path.startsWith('/app/export') }),
			protect({ groups: ['(app)'] })
		);
		const visit = async (url: string) => location((await request(handle, { url, routeId: '/(app)/app/x' })).thrown);
		const required = await request(handle, { url: 'https://app.test/app/export/all?year=2026' }, () => requireUser());

		expect(await visit('https://app.test/app/export/all?year=2026')).toBe('/login');
		expect(await visit('https://app.test/app/orders?page=2')).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
		expect(location(required.thrown)).toBe('/login');
	});

	test('a remote call is neither let in nor refused from where it says it comes from', async () => {
		// The page of a remote call is whatever the caller wrote in a header.
		for (const cookies of [[], signedIn]) {
			let reached = false;
			const { event, thrown, response } = await request(
				guarded(),
				{ url: 'https://app.test/app/orders', routeId: '/(app)/app/orders', isRemoteRequest: true, cookies },
				() => (reached = true)
			);
			expect(event.isRemoteRequest).toBe(true);
			expect(thrown).toBeUndefined();
			expect(response?.status).toBe(200);
			expect(reached).toBe(true);
		}
	});

	test('protect does not even read the page of a remote call', async () => {
		const handle = makeHandle();
		const guard = protect({ groups: ['(app)'] });
		const { thrown } = await request(handle, { isRemoteRequest: true }, async (event) => {
			const response = await guard({ event: withoutPage(event), resolve: async () => new Response('ok') });
			expect(response.status).toBe(200);
		});

		expect(thrown).toBeUndefined();
	});
});

describe('3. sign-in before data: requireUser and optionalUser', () => {
	test('a signed-in user is returned', async () => {
		const { result } = await request(makeHandle(), { cookies: signedIn }, () => requireUser());

		expect(result).toMatchObject({ userId, email: 'kari@example.com', isAnonymous: false });
	});

	test('on a page a visitor is sent to the login page and back', async () => {
		const { thrown } = await request(makeHandle(), { url: 'https://app.test/app/orders?page=2' }, () => requireUser());

		expect(isRedirect(thrown) && thrown.status).toBe(303);
		expect(location(thrown)).toBe('/login?next=%2Fapp%2Forders%3Fpage%3D2');
	});

	test('a remote call from a visitor is answered 401, not a redirect', async () => {
		const { thrown } = await request(
			makeHandle(),
			// The caller claims to stand on the public front page.
			{ url: 'https://app.test/', routeId: '/', isRemoteRequest: true },
			() => requireUser()
		);

		expect(isRedirect(thrown)).toBe(false);
		expect(isHttpError(thrown, 401)).toBe(true);
	});

	test('a remote query never reads the page to decide', async () => {
		const { thrown } = await request(makeHandle(), { isRemoteRequest: true }, (event) =>
			withEvent(withoutPage(event), () => requireUser())
		);

		expect(isHttpError(thrown, 401)).toBe(true);
	});

	test('a query run while a page is rendered sends a visitor to the login page', async () => {
		const { thrown } = await request(makeHandle(), { url: 'https://app.test/app' }, (event) =>
			withEvent(withoutPage(event), () => requireUser())
		);

		expect(location(thrown)).toBe('/login');
	});

	test('the HTTP status of a refused remote call is 401 too', async () => {
		const body = { type: 'error', error: { status: 401, message: 'Unauthorized' } };
		const { response } = await request(
			makeHandle(),
			{ isRemoteRequest: true },
			() => requireUser(),
			() => Response.json(body, { headers: { 'cache-control': 'private, no-store' } })
		);

		expect(response?.status).toBe(401);
		expect(await response?.json()).toEqual(body);
		expect(response?.headers.get('cache-control')).toBe('private, no-store');
	});

	test('a remote call that was not refused keeps its status', async () => {
		const { response } = await request(
			makeHandle(),
			{ isRemoteRequest: true, cookies: signedIn },
			() => requireUser(),
			() => Response.json({ type: 'result', data: '[]' })
		);

		expect(response?.status).toBe(200);
	});

	test('optionalUser gives null for a visitor and the user when signed in', async () => {
		const visitor = await request(makeHandle(), {}, () => optionalUser());
		const user = await request(makeHandle(), { cookies: signedIn }, () => optionalUser());

		expect(visitor.result).toBeNull();
		expect(visitor.thrown).toBeUndefined();
		expect(user.result).toMatchObject({ userId });
	});

	test('without the hook the helpers stop instead of guessing', async () => {
		const passThrough = async ({ event, resolve }: Parameters<ReturnType<typeof makeHandle>>[0]) => resolve(event);
		const { thrown } = await request(passThrough, { cookies: signedIn }, (event) => {
			(event.locals as { auth: unknown }).auth = { userId: 'set-by-someone-else' };
			return requireUser();
		});

		expect(thrown).toBeInstanceOf(Error);
		expect(isRedirect(thrown) || isHttpError(thrown)).toBe(false);
	});

	test('the identity is the one the hook verified, whatever locals says later', async () => {
		const { result } = await request(makeHandle(), {}, (event) => {
			(event.locals as { auth: unknown }).auth = { userId: 'set-by-someone-else', isAnonymous: false };
			return optionalUser();
		});

		expect(result).toBeNull();
	});
});

describe('3. sign-in before data: authed', () => {
	const schema = {
		'~standard': {
			version: 1 as const,
			vendor: 'test',
			validate: (value: unknown) => (typeof value === 'number' ? { value } : { issues: [{ message: 'a number' }] }),
			types: undefined as unknown as { input: number; output: number }
		}
	};

	test.each(['query', 'command', 'form'] as const)(
		'an authed %s answers a visitor 401 before the function runs',
		async (kind) => {
			let ran = false;
			const make = authed()[kind] as unknown as (fn: () => string) => () => Promise<string>;
			const fn = make(() => {
				ran = true;
				return 'secret';
			});

			const { thrown } = await request(makeHandle(), { isRemoteRequest: true }, () => fn());

			expect(isHttpError(thrown, 401)).toBe(true);
			expect(ran).toBe(false);
		}
	);

	test('an authed function refuses a visitor before it looks at the argument', async () => {
		const fn = authed().query(schema, (value: number) => value * 2) as unknown as (arg: unknown) => Promise<number>;

		const { thrown } = await request(makeHandle(), { isRemoteRequest: true }, () => fn('not a number'));

		expect(isHttpError(thrown, 401)).toBe(true);
	});

	test('an authed function runs for a signed-in user, with the argument checked', async () => {
		const fn = authed().query(schema, (value: number) => value * 2) as unknown as (arg: unknown) => Promise<number>;

		const good = await request(makeHandle(), { isRemoteRequest: true, cookies: signedIn }, () => fn(21));
		const bad = await request(makeHandle(), { isRemoteRequest: true, cookies: signedIn }, () => fn('x'));

		expect(good.result).toBe(42);
		expect(bad.thrown).toMatchObject({ status: 400 });
	});

	test('batch and live queries are guarded too', async () => {
		const { query } = authed();
		const batch = query.batch('unchecked', (args: number[]) => (arg: number) => arg + args.length);
		const live = query.live(async function* () {
			yield 'secret';
		});

		for (const fn of [batch, live] as unknown as ((arg?: unknown) => Promise<unknown>)[]) {
			const { thrown } = await request(makeHandle(), { isRemoteRequest: true }, () => fn([1]));
			expect(isHttpError(thrown, 401)).toBe(true);
		}
	});

	test('the wrappers still make remote functions SvelteKit recognises', () => {
		const { query, command, form } = authed();
		const made = [query(() => 1), command(() => 1), form(() => 1)] as unknown as { __: { type: string } }[];

		expect(made.map((fn) => fn.__.type)).toEqual(['query', 'command', 'form']);
	});
});

describe('9. anonymous users are refused by default', () => {
	test('protect refuses an anonymous session', async () => {
		const { thrown } = await request(guarded(), {
			url: 'https://app.test/app',
			routeId: '/(app)/app',
			cookies: anonymous
		});

		expect(location(thrown)).toBe('/login?next=%2Fapp');
	});

	test('requireUser refuses an anonymous session, on a page and in a remote call', async () => {
		const page = await request(makeHandle(), { url: 'https://app.test/app', cookies: anonymous }, () => requireUser());
		const remote = await request(makeHandle(), { isRemoteRequest: true, cookies: anonymous }, () => requireUser());

		expect(page.auth?.isAnonymous).toBe(true);
		expect(location(page.thrown)).toBe('/login?next=%2Fapp');
		expect(isHttpError(remote.thrown, 401)).toBe(true);
	});

	test('authed refuses an anonymous session', async () => {
		const fn = authed().query(() => 'secret') as unknown as () => Promise<string>;
		const { thrown } = await request(makeHandle(), { isRemoteRequest: true, cookies: anonymous }, () => fn());

		expect(isHttpError(thrown, 401)).toBe(true);
	});

	test('optionalUser and the layout data do not count an anonymous session as a user', async () => {
		const { result } = await request(makeHandle(), { cookies: anonymous }, () => ({
			user: optionalUser(),
			data: load({ depends: () => {} })
		}));

		expect(result).toEqual({ user: null, data: { user: null } });
	});

	test('an app that lets anonymous users in says so explicitly', async () => {
		const page = await request(guarded({ groups: ['(app)'], allowAnonymous: true }), {
			routeId: '/(app)/app',
			cookies: anonymous
		});
		const fn = authed({ allowAnonymous: true }).query(() => 'open') as unknown as () => Promise<string>;
		const remote = await request(makeHandle(), { isRemoteRequest: true, cookies: anonymous }, () => ({
			user: requireUser({ allowAnonymous: true }),
			maybe: optionalUser({ allowAnonymous: true }),
			answer: fn()
		}));

		expect(page.thrown).toBeUndefined();
		expect(remote.result?.user.isAnonymous).toBe(true);
		expect(remote.result?.maybe?.isAnonymous).toBe(true);
		expect(await remote.result?.answer).toBe('open');
	});
});

describe('2. no cookies or tokens in page data', () => {
	const depends = () => {};

	test('the layout data holds the id and the address, nothing else', async () => {
		const { result } = await request(makeHandle(), { cookies: signedIn }, () => load({ depends }));

		expect(result).toEqual({ user: { id: userId, email: 'kari@example.com' } });
	});

	test('the layout data of a visitor is null', async () => {
		const { result } = await request(makeHandle(), {}, () => load({ depends }));

		expect(result).toEqual({ user: null });
	});
});

describe('the layout data follows the session', () => {
	test("the load depends on 'supabase:auth', so invalidating that asks the server again who is signed in", async () => {
		const dependencies: string[] = [];
		const event = { depends: (...names: string[]) => void dependencies.push(...names) };

		await request(makeHandle(), { cookies: signedIn }, () => load(event));

		expect(dependencies).toEqual(['supabase:auth']);
	});
});
