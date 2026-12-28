import { error, redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { getContext } from './context.js';
import { loginUrl, pageOf } from './safe-next.js';
/** The verified identity, unless it is an anonymous user the caller has not asked for. */
export function allowed(auth, options) {
    if (!auth)
        return null;
    if (auth.isAnonymous && options?.allowAnonymous !== true)
        return null;
    return auth;
}
/**
 * The page to come back to after login. Inside a remote `query` SvelteKit
 * refuses to tell which page that is; then there is none.
 */
function currentPage(event) {
    try {
        return pageOf(event.url);
    }
    catch {
        return null;
    }
}
/**
 * The signed-in user, or null when nobody is signed in. An anonymous user
 * counts as nobody unless `allowAnonymous` is set.
 */
export function optionalUser(options) {
    return allowed(getContext(getRequestEvent()).auth, options);
}
/**
 * The signed-in user. Without one: a page is redirected to the login page,
 * and a remote call is answered 401. A remote call is never judged by the
 * page it says it comes from, which the caller controls.
 */
export function requireUser(options) {
    const event = getRequestEvent();
    const context = getContext(event);
    const auth = allowed(context.auth, options);
    if (auth)
        return auth;
    if (event.isRemoteRequest) {
        context.refusedRemoteCall = true;
        error(401, 'Unauthorized');
    }
    redirect(303, loginUrl(context.loginPath, currentPage(event)));
}
