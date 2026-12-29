// A Supabase project in memory, behind `fetch`: Auth with ES256-signed access
// tokens, the Auth admin API, and the lock functions of the migration. The
// package under test talks to it through the real @supabase/ssr and
// supabase-js clients, so the tests see what a real project would answer.
import { createChunks, stringToBase64URL } from '@supabase/ssr';
import { vi } from 'vitest';

export const SUPABASE_URL = 'https://project.supabase.test';
export const PUBLISHABLE_KEY = 'sb_publishable_test';
export const SECRET_KEY = 'sb_secret_test';
export const COOKIE_NAME = 'sb-project-auth-token';

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const b64urlJson = (value: unknown) => b64url(encoder.encode(JSON.stringify(value)));

type SigningKey = { privateKey: CryptoKey; jwk: Record<string, unknown> };

async function makeKey(kid: string): Promise<SigningKey> {
	const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
	const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
	return {
		privateKey: pair.privateKey,
		jwk: { ...jwk, kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] }
	};
}

async function sign(key: SigningKey, claims: Record<string, unknown>): Promise<string> {
	const head = b64urlJson({ alg: 'ES256', kid: key.jwk.kid, typ: 'JWT' });
	const body = b64urlJson(claims);
	const signature = await crypto.subtle.sign(
		{ name: 'ECDSA', hash: 'SHA-256' },
		key.privateKey,
		encoder.encode(`${head}.${body}`)
	);
	return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
}

export type FakeUser = {
	id: string;
	email: string | null;
	isAnonymous?: boolean;
	/** False for a user who has not confirmed the address yet (email confirmation is on). */
	confirmed?: boolean;
};
type Behaviour =
	'ok' | 'unknown' | 'rateLimited' | 'projectLimit' | 'notAuthorized' | 'serverError' | 'unreachable' | 'hang';
type LockRow = { attempts: number; lockedUntil: number | null; lastAttemptAt: number };

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

// One signing key for the whole test file: supabase-js keeps the project's
// public keys for ten minutes, as it does in an app.
const projectKey = makeKey('test-key');
const forgersKey = makeKey('test-key'); // the same key id, another key

export async function createFakeSupabase() {
	const key = await projectKey;
	const otherKey = await forgersKey;

	const users = new Map<string, FakeUser>(); // by email
	const codes = new Map<string, string>(); // by email: the code of the magic link email
	// By email: the code of the confirmation email. Auth keeps the two apart,
	// and a user who has not confirmed the address may hold both.
	const confirmationCodes = new Map<string, string>();
	// What a refresh keeps of a session: the user and how the session began.
	const refreshTokens = new Map<string, { user: FakeUser; amr: unknown }>();
	const lock = new Map<string, LockRow>();
	const calls: {
		method: string;
		path: string;
		body: unknown;
		authorization: string | null;
		/** The schema a request to the database names: the profile header PostgREST reads. */
		schema: string | null;
	}[] = [];
	const state = {
		otp: new Map<string, Behaviour>(), // by email; default 'ok' for known, 'unknown' otherwise
		verify: 'ok' as Behaviour,
		/** Refreshing a token. */
		token: 'ok' as Behaviour,
		/** How many refreshes fail on the network before Supabase answers again. */
		tokenBlips: 0,
		/** Fetching the project's public keys. */
		jwks: 'ok' as Behaviour,
		/** Whether the project asks new users to confirm the address (`enable_confirmations`). */
		confirmation: false,
		/** How long Supabase takes to answer, in milliseconds, by path. */
		slow: new Map<string, number>(),
		/** True when the tokens Auth hands out are signed with a key the project does not publish. */
		forgedTokens: false,
		logout: 'ok' as Behaviour,
		lockRpc: 'ok' as Behaviour,
		now: () => Date.now()
	};
	let nextId = 1;

	function claimsFor(user: FakeUser, overrides: Record<string, unknown> = {}) {
		const now = Math.floor(state.now() / 1000);
		return {
			iss: `${SUPABASE_URL}/auth/v1`,
			sub: user.id,
			aud: 'authenticated',
			role: 'authenticated',
			aal: 'aal1',
			session_id: `session-${user.id}`,
			iat: now,
			exp: now + 3600,
			email: user.email ?? '',
			is_anonymous: user.isAnonymous === true,
			amr: [{ method: user.isAnonymous ? 'anonymous' : 'otp', timestamp: now - 60 }],
			...overrides
		};
	}

	async function sessionFor(user: FakeUser, overrides: Record<string, unknown> = {}) {
		const claims = claimsFor(user, overrides);
		const refresh = `refresh-${nextId++}`;
		refreshTokens.set(refresh, { user, amr: claims.amr });
		return {
			access_token: await sign(state.forgedTokens ? otherKey : key, claims),
			refresh_token: refresh,
			token_type: 'bearer',
			expires_in: 3600,
			expires_at: claims.exp as number,
			user: {
				id: user.id,
				email: user.email ?? undefined,
				aud: 'authenticated',
				role: 'authenticated',
				is_anonymous: user.isAnonymous === true,
				app_metadata: {},
				user_metadata: {},
				created_at: new Date(0).toISOString()
			}
		};
	}

	function addUser(email: string | null, extra: Partial<FakeUser> = {}): FakeUser {
		const user = { id: `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`, email, ...extra };
		if (email) users.set(email, user);
		return user;
	}

	/** The lock functions of the migration, in memory. */
	function lockRpc(name: string, email: string): unknown {
		const now = state.now();
		const row = lock.get(email);
		if (name === 'mrhaugen_auth_locked_until') {
			return row?.lockedUntil && row.lockedUntil > now ? new Date(row.lockedUntil).toISOString() : null;
		}
		if (name === 'mrhaugen_auth_clear') {
			lock.delete(email);
			return null;
		}
		if (name === 'mrhaugen_auth_release') {
			if (row) lock.set(email, { ...row, attempts: Math.max(row.attempts - 1, 0), lockedUntil: null });
			return null;
		}
		if (name === 'mrhaugen_auth_attempt') {
			if (row?.lockedUntil && row.lockedUntil > now) {
				return {
					allowed: false,
					attempt: row.attempts,
					locked_until: new Date(row.lockedUntil).toISOString(),
					locks: false,
					replace_code: false
				};
			}
			const stale = !row || row.lockedUntil !== null || row.lastAttemptAt < now - 24 * 3600_000;
			const attempts = (stale ? 0 : row.attempts) + 1;
			const lockedUntil = attempts >= 5 ? now + 15 * 60_000 : null;
			lock.set(email, { attempts, lockedUntil, lastAttemptAt: now });
			return {
				allowed: true,
				attempt: attempts,
				locked_until: lockedUntil ? new Date(lockedUntil).toISOString() : null,
				locks: lockedUntil !== null,
				replace_code: lockedUntil !== null && users.has(email)
			};
		}
		throw new Error(`unknown rpc ${name}`);
	}

	async function respond(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const path = url.pathname;
		const authorization = request.headers.get('authorization');
		const text = request.method === 'GET' ? '' : await request.text();
		const body = text ? JSON.parse(text) : null;
		const schema = request.headers.get('content-profile') ?? request.headers.get('accept-profile');
		calls.push({ method: request.method, path, body, authorization, schema });
		const isSecret = authorization === `Bearer ${SECRET_KEY}`;
		const delay = state.slow.get(path);
		if (delay) await new Promise((resolve) => setTimeout(resolve, delay));

		if (path === '/auth/v1/.well-known/jwks.json') {
			if (state.jwks === 'unreachable') throw new TypeError('fetch failed');
			if (state.jwks === 'serverError') return json({ code: 503, msg: 'down' }, 503);
			return json({ keys: [key.jwk] });
		}

		if (path === '/auth/v1/otp') {
			const email = String(body.email);
			const known = users.has(email);
			const behaviour = state.otp.get(email) ?? (known || body.create_user ? 'ok' : 'unknown');
			if (behaviour === 'unreachable') throw new TypeError('fetch failed');
			// As Auth v2.197.0 words them: one code for both limits, told apart by the message.
			if (behaviour === 'rateLimited')
				return json(
					{
						code: 429,
						error_code: 'over_email_send_rate_limit',
						msg: 'For security purposes, you can only request this after 19 seconds.'
					},
					429
				);
			if (behaviour === 'projectLimit')
				return json({ code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' }, 429);
			// The message of this one names the address.
			if (behaviour === 'notAuthorized')
				return json(
					{
						code: 400,
						error_code: 'email_address_not_authorized',
						msg: `Email address "${email}" cannot be used as it is not authorized`
					},
					400
				);
			if (behaviour === 'serverError') return json({ code: 500, error_code: 'unexpected_failure', msg: 'smtp' }, 500);
			if (behaviour === 'unknown')
				return json({ code: 422, error_code: 'otp_disabled', msg: 'Signups not allowed for otp' }, 422);
			// With confirmation on, a new user is made unconfirmed.
			const user = users.get(email) ?? addUser(email, { confirmed: !state.confirmation });
			if (user.confirmed === false) confirmationCodes.set(email, '123456');
			else codes.set(email, '123456');
			return json({});
		}

		if (path === '/auth/v1/verify') {
			if (state.verify === 'unreachable') throw new TypeError('fetch failed');
			if (state.verify === 'rateLimited')
				return json({ code: 429, error_code: 'over_request_rate_limit', msg: 'slow down' }, 429);
			const email = String(body.email);
			const user = users.get(email);
			// As Auth does for `type: 'email'`: the code of either email is taken.
			const slot = [confirmationCodes, codes].find((held) => held.get(email) === body.token);
			if (!user || !slot) {
				return json({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403);
			}
			slot.delete(email);
			user.confirmed = true;
			return json(await sessionFor(user));
		}

		if (path === '/auth/v1/token') {
			if (state.tokenBlips > 0) {
				state.tokenBlips -= 1;
				throw new TypeError('fetch failed');
			}
			if (state.token === 'unreachable') throw new TypeError('fetch failed');
			if (state.token === 'serverError') return json({ code: 503, msg: 'upstream is down' }, 503);
			if (state.token === 'rateLimited')
				return json({ code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 429);
			const known = refreshTokens.get(String(body.refresh_token));
			if (!known) {
				return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
			}
			refreshTokens.delete(String(body.refresh_token));
			// A refreshed token tells of the same sign-in as the one before it.
			return json(await sessionFor(known.user, { amr: known.amr }));
		}

		if (path === '/auth/v1/user') {
			// Auth never accepts a token it did not sign.
			return json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, 403);
		}

		if (path === '/auth/v1/logout') {
			if (state.logout === 'unreachable') throw new TypeError('fetch failed');
			if (state.logout === 'hang') return new Promise<Response>(() => {});
			return new Response(null, { status: 204 });
		}

		if (path === '/auth/v1/admin/generate_link') {
			if (!isSecret) return json({ code: 403, error_code: 'not_admin', msg: 'forbidden' }, 403);
			const email = String(body.email);
			const code = String(100000 + nextId++);
			if (body.type === 'signup') {
				// As Auth does: refused for a user who has confirmed; for one who has
				// not, a new confirmation code and nothing else (the password is not set).
				const user = users.get(email) ?? addUser(email, { confirmed: false });
				if (user.confirmed !== false) {
					return json({ code: 422, error_code: 'email_exists', msg: 'already registered' }, 422);
				}
				confirmationCodes.set(email, code);
				return json({ action_link: 'https://link.invalid', email_otp: code, hashed_token: 'h' });
			}
			// As Auth does: a magic link for an address without a user makes the user.
			if (!users.has(email)) addUser(email);
			codes.set(email, code);
			return json({ action_link: 'https://link.invalid', email_otp: code, hashed_token: 'h' });
		}

		// The lock functions of the migration: in `public`, for the secret key only.
		if (path.startsWith('/rest/v1/rpc/mrhaugen_auth_')) {
			if (schema !== 'public') {
				return json({ code: 'PGRST202', message: `no such function in the schema ${schema}` }, 404);
			}
			if (!isSecret) return json({ code: '42501', message: 'permission denied' }, 403);
			if (state.lockRpc === 'unreachable') throw new TypeError('fetch failed');
			if (state.lockRpc === 'serverError') return json({ code: 'XX000', message: 'boom' }, 500);
			return json(lockRpc(path.slice('/rest/v1/rpc/'.length), String(body.p_email).trim().toLowerCase()));
		}

		// The app's own tables and functions, in whatever schema it names: empty.
		if (path.startsWith('/rest/v1/')) return json([]);

		return json({ msg: `not found: ${path}` }, 404);
	}

	const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => respond(new Request(input, init)));
	vi.stubGlobal('fetch', fetchMock);

	/** The cookies @supabase/ssr would set for a session, chunked when long. */
	function cookiesFor(session: unknown): { name: string; value: string }[] {
		return createChunks(COOKIE_NAME, 'base64-' + stringToBase64URL(JSON.stringify(session)));
	}

	return {
		state,
		users,
		codes,
		confirmationCodes,
		lock,
		calls,
		fetchMock,
		addUser,
		claimsFor,
		sessionFor,
		cookiesFor,
		/** A token with these claims, signed by the project. */
		token: (claims: Record<string, unknown>) => sign(key, claims),
		/** A token with these claims, signed by someone else's key with the same key id. */
		forgedToken: (claims: Record<string, unknown>) => sign(otherKey, claims),
		callsTo: (path: string) => calls.filter((call) => call.path === path)
	};
}

export type FakeSupabase = Awaited<ReturnType<typeof createFakeSupabase>>;
