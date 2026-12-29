import { createServerClient } from '@supabase/ssr';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { setContext, type RequestContext } from './context.js';
import { clearSiteHint, hasAuthCookie, isSignedInHint, sessionCookieOptions } from './cookies.js';
import { patientFetch } from './refresh.js';
import { createSecretApi } from './secret.js';
import type { SchemaOf } from './database.js';
import type { Auth, AuthLocals, SupabaseAuthOptions } from './types.js';

type Claims = Record<string, unknown>;
type SessionCookie = { name: string; value: string; options: Record<string, unknown> };

/**
 * The ways to start a session that take something Supabase sent to the
 * address, as Supabase Auth names them in the `amr` claim. `otp` is a code
 * typed in or a link followed from an email; a link followed in a PKCE flow
 * is named after the email it came in. A refreshed token keeps the claim of
 * the token before it.
 */
const PROVES_MAILBOX: readonly string[] = ['otp', 'magiclink', 'email/signup', 'invite', 'recovery', 'email_change'];

/** How `amr` names a token granted to an OAuth client: `oauth_provider/authorization_code`. */
const OAUTH_GRANT = 'oauth_provider';

/** Every way the token says its session was signed in: the methods of its `amr` claim. */
function signInMethods(amr: unknown): string[] {
	const methods: string[] = [];
	for (const entry of Array.isArray(amr) ? amr : []) {
		if (typeof entry === 'string') methods.push(entry);
		else if (typeof entry?.method === 'string') methods.push(entry.method);
	}
	return methods;
}

/** The sign-in the token tells of: the latest entry of its `amr` claim. */
function lastSignIn(amr: unknown): Pick<Auth, 'signedInAt' | 'signedInWith'> {
	let at: number | null = null;
	let method: string | null = null;
	for (const entry of Array.isArray(amr) ? amr : []) {
		if (typeof entry === 'string') {
			method ??= entry;
		} else if (typeof entry?.method === 'string' && typeof entry.timestamp === 'number') {
			if (at === null || entry.timestamp > at) {
				at = entry.timestamp;
				method = entry.method;
			}
		}
	}
	return { signedInAt: at === null ? null : new Date(at * 1000), signedInWith: method };
}

/**
 * Whether the token was granted to an OAuth client. Supabase Auth can be an
 * OAuth server: such a token is signed by the project and names the user, and
 * it carries `client_id` and a method named `oauth_provider/…`. It was handed
 * to another program, not to this browser.
 */
function issuedToClient(claims: Claims): boolean {
	const client = claims.client_id;
	if (client !== undefined && client !== null && client !== '') return true;
	return signInMethods(claims.amr).some((method) => method === OAUTH_GRANT || method.startsWith(`${OAUTH_GRANT}/`));
}

/** Who the token names, or null when it is not one a browser signs in with. */
function authOf(claims: Claims): Auth | null {
	if (typeof claims.sub !== 'string' || claims.sub === '') return null;
	// Never a sign-in, whatever the app accepts: nothing after this sees a user.
	if (issuedToClient(claims)) return null;
	return Object.freeze({
		userId: claims.sub,
		email: typeof claims.email === 'string' && claims.email !== '' ? claims.email : null,
		...lastSignIn(claims.amr),
		isAnonymous: claims.is_anonymous === true
	});
}

/**
 * Whether Supabase failed to answer, as opposed to answering no: the network
 * or a 5xx (auth-js calls both retryable), a rate limit, or an answer that is
 * not Auth's own. A token Supabase refuses comes back as a 4xx from Auth.
 */
function isOutage(error: { name?: string; status?: number }): boolean {
	const status = error.status ?? 0;
	return (
		error.name === 'AuthRetryableFetchError' || error.name === 'AuthUnknownError' || status === 429 || status >= 500
	);
}

const NOBODY = { claims: null, unavailable: false };
const UNAVAILABLE = { claims: null, unavailable: true };

/**
 * Who the request is, from the signature of its access token. getClaims()
 * checks the token against the project's public keys (or asks Supabase when
 * the project signs with a shared secret) and refreshes a token that has run
 * out. What the cookie says about the user is never read. A token that is
 * not verified means nobody is signed in, also when the reason is that
 * Supabase could not be asked: that is told apart, never trusted.
 */
async function identify(
	supabase: AuthLocals['supabase'],
	event: RequestEvent
): Promise<{ claims: Claims | null; unavailable: boolean }> {
	if (!hasAuthCookie(event.cookies)) return NOBODY;
	try {
		const { data, error } = await supabase.auth.getClaims();
		if (error) return isOutage(error) ? UNAVAILABLE : NOBODY;
		return data ? { claims: data.claims, unavailable: false } : NOBODY;
	} catch {
		return NOBODY;
	}
}

/** The response with a header set, also when its headers cannot be changed. */
function withHeader(response: Response, name: string, value: string): Response {
	try {
		response.headers.set(name, value);
		return response;
	} catch {
		const headers = new Headers(response.headers);
		headers.set(name, value);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers
		});
	}
}

/**
 * SvelteKit answers a failed remote call with HTTP 200 and the error in the
 * body. When the call was refused for want of a sign-in (401), or because
 * Supabase could not say who is calling (503), the status says so too. The
 * body is unchanged, and SvelteKit's client reads it the same way.
 */
async function withRefusalStatus(response: Response, status: 401 | 503): Promise<Response> {
	if (response.status !== 200) return response;
	const body = await response.text();
	let refused = false;
	try {
		const parsed = JSON.parse(body);
		refused = parsed?.type === 'error' && parsed.error?.status === status;
	} catch {
		// not the answer of a remote call: left as it is
	}
	return new Response(body, {
		status: refused ? status : response.status,
		statusText: refused ? (status === 401 ? 'Unauthorized' : 'Service Unavailable') : response.statusText,
		headers: response.headers
	});
}

/**
 * The hook that answers «who is this, and are they signed in». Put it first
 * in `handle`. It sets `locals.supabase`, the Supabase client of the request,
 * and `locals.auth`, the verified identity or null.
 */
export function supabaseAuth<
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
	Database = any,
	SchemaName extends SchemaOf<Database> = SchemaOf<Database>
>(options: SupabaseAuthOptions<SchemaName>): Handle {
	const { url, publishableKey } = options;
	// The schema of the app's own tables. The lock has its own client, which reads `public`.
	const schema = (options.schema || 'public') as SchemaName;
	const browserClient = options.browserClient === true;
	const siteHint = options.siteHint ?? null;
	const loginPath = options.loginPath ?? '/login';
	const allowNext = options.allowNext ?? null;
	const allowSignInWith = options.allowSignInWith ?? [];
	/** Whether a session started with these methods counts as a sign-in to this app. */
	const accepts = (methods: string[]) =>
		allowSignInWith === 'any' ||
		methods.some((method) => PROVES_MAILBOX.includes(method) || allowSignInWith.includes(method));
	const cookieOptions = sessionCookieOptions.bind(null, browserClient);
	const secret = createSecretApi(url, options.secretKey);

	return async ({ event, resolve }) => {
		if (!url || !publishableKey) {
			throw new Error('@mrhaugen/supabase-auth: `url` and `publishableKey` must be set');
		}

		let wroteSessionCookie = false;
		const write = (cookies: SessionCookie[]) => {
			for (const { name, value, options: fromSupabase } of cookies) {
				// Ours last, and never a Domain: the session stays on this host.
				event.cookies.set(name, value, { ...fromSupabase, ...cookieOptions(), domain: undefined });
			}
			wroteSessionCookie ||= cookies.length > 0;
		};
		// While the hook finds out who this is, what the client wants to write waits.
		let held: SessionCookie[] | null = [];
		const supabase = createServerClient<Database, SchemaName>(url, publishableKey, {
			db: { schema },
			global: { fetch: patientFetch() },
			cookieOptions: cookieOptions(),
			cookies: {
				getAll: () => event.cookies.getAll(),
				setAll: (cookies) => (held ? void held.push(...cookies) : write(cookies))
			}
		});

		const { claims, unavailable } = await identify(supabase as AuthLocals['supabase'], event);
		const waiting = held;
		held = null;
		// auth-js drops a session it could not refresh when the answer was a
		// rate limit. That is an outage, not a sign-out: the browser keeps its cookies.
		if (!unavailable) write(waiting);

		const auth = claims && authOf(claims);
		const accepted = auth !== null && accepts(signInMethods(claims?.amr));
		const locals = event.locals as AuthLocals<Database, SchemaName>;
		locals.supabase = supabase;
		locals.auth = auth;

		const context: RequestContext = {
			url,
			publishableKey,
			browserClient,
			siteHint,
			loginPath,
			allowNext,
			secret,
			auth,
			accepted,
			unavailable,
			refusedRemoteCall: false
		};
		setContext(event, context);

		// A hint left behind by a session that has ended, or beside one that does not count.
		const signedIn = auth !== null && (accepted || auth.isAnonymous);
		if (!signedIn && !unavailable && siteHint && isSignedInHint(event.cookies)) {
			clearSiteHint(event.cookies, siteHint);
		}

		let response = await resolve(event);

		// A response that carries a session cookie is for this browser alone.
		// (A redirect thrown by a later hook does not come this way; SvelteKit
		// answers it itself, with a status no shared cache keeps.)
		if (wroteSessionCookie) response = withHeader(response, 'cache-control', 'private, no-store');
		if (context.refusedRemoteCall && event.isRemoteRequest) {
			response = await withRefusalStatus(response, context.refusedRemoteCall);
		}
		return response;
	};
}
