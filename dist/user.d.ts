import type { Auth, GuardOptions } from './types.js';
/** The verified identity, unless it is an anonymous user the caller has not asked for. */
export declare function allowed(auth: Auth | null, options: GuardOptions | undefined): Auth | null;
/**
 * The signed-in user, or null when nobody is signed in. An anonymous user
 * counts as nobody unless `allowAnonymous` is set.
 */
export declare function optionalUser(options?: GuardOptions): Auth | null;
/**
 * The signed-in user. Without one: a page is redirected to the login page,
 * and a remote call is answered 401. A remote call is never judged by the
 * page it says it comes from, which the caller controls.
 */
export declare function requireUser(options?: GuardOptions): Auth;
