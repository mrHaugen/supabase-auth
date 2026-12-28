import { isHttpError, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, test } from 'vitest';
import { authed, isSignedInHint, optionalUser, protect, requireUser } from '../../src/index.ts';
import { load } from '../../src/layout-server.ts';
import { makeHandle, request, sequence } from './helpers/app.ts';
import { createFakeSupabase, type FakeSupabase, type FakeUser } from './helpers/fake-supabase.ts';
import { verify } from './helpers/login.ts';

// Only a session that proves its user reads the mail of the address counts,
// unless the app says otherwise. In a shared Supabase project someone may
// have made an account with a password for an address that is not theirs:
// that session is valid, signed by Supabase, and carries the address.

let fake: FakeSupabase;
let user: FakeUser;

beforeEach(async () => {
	fake = await createFakeSupabase();
	user = fake.addUser('kari@example.com');
});

const amrOf = (...methods: string[]) =>
	methods.map((method, index) => ({ method, timestamp: Math.floor(Date.now() / 1000) - 600 + index }));

/** The cookies of a session of the user, started the way `amr` tells. */
const startedWith = async (amr: unknown) => fake.cookiesFor(await fake.sessionFor(user, { amr }));

const location = (thrown: unknown) => (isRedirect(thrown) ? thrown.location : null);
const noop = () => {};

type Options = Parameters<typeof makeHandle>[0];

/** What every guard of the package says about the session in these cookies. */
async function guards(cookies: { name: string; value: string }[], options: Options = {}) {
	const handle = makeHandle(options);
	const page = await request(
		sequence(handle, protect({ groups: ['(app)'] })),
		{ url: 'https://app.test/app', routeId: '/(app)/app', cookies },
		noop
	);
	const onPage = await request(handle, { url: 'https://app.test/app', cookies }, () => requireUser());
	const remote = await request(handle, { isRemoteRequest: true, cookies }, () => requireUser());
	const secret = authed().query(() => 'secret') as unknown as () => Promise<string>;
	const viaAuthed = await request(handle, { isRemoteRequest: true, cookies }, () => secret());
	const open = await request(handle, { cookies }, () => ({ user: optionalUser(), data: load({ depends: noop }) }));
	return {
		/** `locals.auth`: what the token says, whether it counts or not. */
		auth: open.auth,
		protect: location(page.thrown) ?? (page.thrown ? 'error' : 'in'),
		requireUserOnPage: location(onPage.thrown) ?? (onPage.result ? 'in' : 'error'),
		requireUserInRemoteCall: isHttpError(remote.thrown) ? remote.thrown.status : remote.result ? 'in' : 'error',
		authed: isHttpError(viaAuthed.thrown) ? viaAuthed.thrown.status : viaAuthed.result,
		optionalUser: open.result?.user?.email ?? null,
		layout: open.result?.data.user?.email ?? null
	};
}

const IN = {
	protect: 'in',
	requireUserOnPage: 'in',
	requireUserInRemoteCall: 'in',
	authed: 'secret',
	optionalUser: 'kari@example.com',
	layout: 'kari@example.com'
};
const NOBODY = {
	protect: '/login?next=%2Fapp',
	requireUserOnPage: '/login?next=%2Fapp',
	requireUserInRemoteCall: 401,
	authed: 401,
	optionalUser: null,
	layout: null
};

describe('only sessions that prove the mailbox count', () => {
	// What Supabase Auth 2.197 calls a session started from something it sent
	// to the address: a typed code or a followed link gives `otp`; a link
	// followed in a PKCE flow is named after the email.
	test.each(['otp', 'magiclink', 'email/signup', 'invite', 'recovery', 'email_change'])(
		'a session started with %s is signed in',
		async (method) => {
			const seen = await guards(await startedWith(amrOf(method)));

			expect(seen).toMatchObject(IN);
			expect(seen.auth).toMatchObject({ email: 'kari@example.com', signedInWith: method });
		}
	);

	test.each(['password', 'oauth', 'sso/saml', 'web3', 'totp', 'token_refresh', 'a-method-of-the-future'])(
		'a session started with %s is nobody, though it is valid and carries the address',
		async (method) => {
			const seen = await guards(await startedWith(amrOf(method)));

			expect(seen).toMatchObject(NOBODY);
			// `locals.auth` still tells the truth.
			expect(seen.auth).toMatchObject({ userId: user.id, email: 'kari@example.com', signedInWith: method });
		}
	);

	test.each([
		['no amr claim', undefined],
		['an empty amr claim', []],
		['an amr claim that is not a list', 'otp'],
		['entries that name no method', [{ timestamp: 1 }, null, 7]]
	])('a session with %s is nobody', async (_name, amr) => {
		const session = await fake.sessionFor(user);
		const claims = { ...fake.claimsFor(user), amr };
		if (amr === undefined) delete (claims as { amr?: unknown }).amr;
		const cookies = fake.cookiesFor({ ...session, access_token: await fake.token(claims) });

		const seen = await guards(cookies);

		expect(seen).toMatchObject(NOBODY);
		expect(seen.auth).toMatchObject({ email: 'kari@example.com', signedInWith: null });
	});

	test('the methods are also read when the claim lists them as plain names', async () => {
		expect(await guards(await startedWith(['otp']))).toMatchObject(IN);
		expect(await guards(await startedWith(['password']))).toMatchObject(NOBODY);
	});

	test('a second factor does not turn a password into proof of the mailbox', async () => {
		const passwordAndCode = await guards(await startedWith(amrOf('password', 'totp')));
		const mailAndCode = await guards(await startedWith(amrOf('otp', 'totp')));

		expect(passwordAndCode).toMatchObject(NOBODY);
		expect(mailAndCode).toMatchObject(IN);
		expect(mailAndCode.auth?.signedInWith).toBe('totp');
	});

	test('a password session is still nobody after its token is refreshed', async () => {
		const past = Math.floor(Date.now() / 1000) - 7200;
		const old = await fake.sessionFor(user, { iat: past, exp: past + 3600, amr: amrOf('password') });
		const cookies = fake.cookiesFor({ ...old, expires_at: past + 3600 });

		const refreshed = await request(makeHandle(), { cookies }, () => optionalUser());

		expect(fake.callsTo('/auth/v1/token')).toHaveLength(1);
		// The server holds a fresh, valid token for the address …
		expect(refreshed.written.length).toBeGreaterThan(0);
		expect(refreshed.auth).toMatchObject({ email: 'kari@example.com', signedInWith: 'password' });
		// … and it counts no more than the one before it, now or on the next request.
		expect(refreshed.result).toBeNull();
		const next = [...refreshed.jar].map(([name, value]) => ({ name, value }));
		expect(await guards(next)).toMatchObject(NOBODY);
		expect(fake.callsTo('/auth/v1/token')).toHaveLength(1);
	});

	test('a session that does not count keeps its cookies, and the hint for the website goes', async () => {
		const cookies = [...(await startedWith(amrOf('password'))), { name: 'signed_in', value: '1' }];

		const { written, event } = await request(makeHandle({ siteHint: {} }), { cookies });

		expect(written.filter(({ name }) => name.startsWith('sb-'))).toEqual([]);
		expect(isSignedInHint(event.cookies)).toBe(false);
	});

	test('the person who does read the mail signs in with a code over such a session', async () => {
		const password = await startedWith(amrOf('password'));
		fake.codes.set('kari@example.com', '123456');

		const signedIn = await verify('kari@example.com', '123456', { afterLogin: '/app' }, { cookies: password });

		expect(signedIn.redirectedTo).toBe('/app');
		const cookies = [...signedIn.jar].map(([name, value]) => ({ name, value }));
		expect(await guards(cookies)).toMatchObject(IN);
	});
});

describe('an app that accepts other ways to sign in says so', () => {
	test('allowSignInWith names the methods it accepts besides those that prove the mailbox', async () => {
		const options = { allowSignInWith: ['password'] };

		expect(await guards(await startedWith(amrOf('password')), options)).toMatchObject(IN);
		expect(await guards(await startedWith(amrOf('password', 'totp')), options)).toMatchObject(IN);
		expect(await guards(await startedWith(amrOf('otp')), options)).toMatchObject(IN);
		expect(await guards(await startedWith(amrOf('oauth')), options)).toMatchObject(NOBODY);
	});

	test("allowSignInWith: 'any' accepts every session of a user, as version 0.1 did", async () => {
		const options = { allowSignInWith: 'any' as const };

		expect(await guards(await startedWith(amrOf('password')), options)).toMatchObject(IN);
		expect(await guards(await startedWith(amrOf('oauth')), options)).toMatchObject(IN);
		expect(await guards(await startedWith([]), options)).toMatchObject(IN);
	});

	test('an anonymous session is let in by allowAnonymous alone, as before', async () => {
		const anonymous = fake.cookiesFor(await fake.sessionFor(fake.addUser(null, { isAnonymous: true })));

		for (const options of [{}, { allowSignInWith: 'any' as const }, { allowSignInWith: ['anonymous'] }]) {
			const handle = makeHandle(options);
			const refused = await request(handle, { isRemoteRequest: true, cookies: anonymous }, () => ({
				user: optionalUser(),
				layout: load({ depends: noop })
			}));
			const let_in = await request(handle, { isRemoteRequest: true, cookies: anonymous }, () =>
				requireUser({ allowAnonymous: true })
			);
			const page = await request(
				sequence(handle, protect({ groups: ['(app)'], allowAnonymous: true })),
				{ routeId: '/(app)/app', cookies: anonymous },
				noop
			);

			expect(refused.result).toEqual({ user: null, layout: { user: null } });
			expect(let_in.result).toMatchObject({ isAnonymous: true, signedInWith: 'anonymous' });
			expect(page.thrown).toBeUndefined();
		}
	});
});

// Supabase Auth can be an OAuth server. A token it grants to a client is
// signed by the project and names the user, and it carries `client_id`. It
// was given to another program, never to this browser.
describe('a token issued to an OAuth client is never a browser sign-in', () => {
	const CLIENT = { client_id: 'a-client-of-the-project' };
	const GRANT = 'oauth_provider/authorization_code';
	const EVERY_WAY = [
		{},
		{ allowSignInWith: 'any' as const },
		{ allowSignInWith: [GRANT, 'oauth_provider', 'otp'] },
		{ allowSignInWith: 'any' as const, siteHint: {} }
	];

	/** The cookies someone gets by pasting a token with these claims into the session cookie. */
	const pasted = async (claims: Record<string, unknown>, of: FakeUser = user) => {
		const session = await fake.sessionFor(of);
		return fake.cookiesFor({ ...session, access_token: await fake.token({ ...fake.claimsFor(of), ...claims }) });
	};

	test.each([
		['the claim and the method of the grant', { ...CLIENT, amr: amrOf(GRANT) }],
		['the claim alone, beside a method that proves the mailbox', { ...CLIENT, amr: amrOf('otp') }],
		['the claim alone, without a method', { ...CLIENT, amr: [] }],
		['the method alone', { amr: amrOf(GRANT) }],
		['the method alone, as a plain name', { amr: [GRANT] }],
		['the method beside one that proves the mailbox', { amr: amrOf('otp', GRANT) }],
		['a grant of another kind', { amr: amrOf('oauth_provider/refresh_token') }]
	])('%s: nobody, whatever the app accepts', async (_name, claims) => {
		const cookies = await pasted(claims);

		for (const options of EVERY_WAY) {
			const seen = await guards(cookies, options);

			expect(seen, JSON.stringify(options)).toMatchObject(NOBODY);
			expect(seen.auth, JSON.stringify(options)).toBeNull();
		}
	});

	test('such a token of an anonymous user is nobody too, also where anonymous users are let in', async () => {
		const anonymous = fake.addUser(null, { isAnonymous: true });
		const cookies = await pasted(CLIENT, anonymous);
		const handle = makeHandle({ allowSignInWith: 'any' });

		const remote = await request(handle, { isRemoteRequest: true, cookies }, () =>
			optionalUser({ allowAnonymous: true })
		);
		const page = await request(
			sequence(handle, protect({ groups: ['(app)'], allowAnonymous: true })),
			{ url: 'https://app.test/app', routeId: '/(app)/app', cookies },
			noop
		);

		expect(remote.result).toBeNull();
		expect(location(page.thrown)).toBe('/login?next=%2Fapp');
	});

	test('the hint for the website goes, and the cookies are left as they are', async () => {
		const cookies = [...(await pasted({ ...CLIENT, amr: amrOf(GRANT) })), { name: 'signed_in', value: '1' }];

		const { written, event } = await request(makeHandle({ allowSignInWith: 'any', siteHint: {} }), { cookies });

		expect(written.filter(({ name }) => name.startsWith('sb-'))).toEqual([]);
		expect(isSignedInHint(event.cookies)).toBe(false);
	});

	test('a session of the browser is not mistaken for one: no client, a method that is no grant', async () => {
		for (const claims of [{ client_id: null }, { client_id: '' }, { amr: amrOf('oauth') }]) {
			const seen = await guards(await pasted(claims), { allowSignInWith: 'any' });

			expect(seen, JSON.stringify(claims)).toMatchObject(IN);
		}
	});
});
