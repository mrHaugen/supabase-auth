import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { getContext } from './context.js';
import { loginUrl, pageOf } from './safe-next.js';
import type { RequestContext } from './context.js';
import type { Auth, GuardOptions } from './types.js';

/**
 * The verified identity when the session counts: started in a way the app
 * accepts, or that of an anonymous user the caller has asked for.
 */
export function allowed(
	context: Pick<RequestContext, 'auth' | 'accepted'>,
	options: GuardOptions | undefined
): Auth | null {
	const { auth } = context;
	if (!auth) return null;
	// An anonymous user has no address to prove: `allowAnonymous` alone decides.
	if (auth.isAnonymous) return options?.allowAnonymous === true ? auth : null;
	return context.accepted ? auth : null;
}

/**
 * The page to come back to after login. Inside a remote `query` SvelteKit
 * refuses to tell which page that is; then there is none.
 */
function currentPage(event: RequestEvent): string | null {
	try {
		return pageOf(event.url);
	} catch {
		return null;
	}
}

/**
 * The signed-in user, or null when nobody is signed in. A session started in
 * a way the app does not accept counts as nobody, and so does an anonymous
 * user unless `allowAnonymous` is set. Null also while Supabase cannot say
 * who this is: `authUnavailable()` tells when that is why.
 */
export function optionalUser(options?: GuardOptions): Auth | null {
	return allowed(getContext(getRequestEvent()), options);
}

/**
 * Whether Supabase could not say who this is: the request carries a session
 * whose token had to be refreshed or checked, and Supabase did not answer.
 * `optionalUser()` gives null then, as it does when nobody is signed in; this
 * tells the two apart. False for a visitor without a session, for a session
 * Supabase refused, and for anyone who is signed in.
 *
 * ```ts
 * const user = optionalUser();
 * if (!user && authUnavailable()) error(503, 'Service Unavailable');
 * ```
 *
 * Call it where SvelteKit knows the request: a hook after `supabaseAuth()`, a
 * load, an endpoint, a remote function.
 */
export function authUnavailable(): boolean {
	return getContext(getRequestEvent()).unavailable;
}

/**
 * The signed-in user. Without one: a page is redirected to the login page,
 * and a remote call is answered 401. A remote call is never judged by the
 * page it says it comes from, which the caller controls. While Supabase
 * cannot say who this is, both are answered 503.
 */
export function requireUser(options?: GuardOptions): Auth {
	const event = getRequestEvent();
	const context = getContext(event);
	const auth = allowed(context, options);
	if (auth) return auth;

	if (context.unavailable) {
		if (event.isRemoteRequest) context.refusedRemoteCall = 503;
		error(503, 'Service Unavailable');
	}
	if (event.isRemoteRequest) {
		context.refusedRemoteCall = 401;
		error(401, 'Unauthorized');
	}
	redirect(303, loginUrl(context.loginPath, currentPage(event), context.allowNext));
}
