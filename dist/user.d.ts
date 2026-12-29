import type { RequestContext } from './context.js';
import type { Auth, GuardOptions } from './types.js';
/**
 * The verified identity when the session counts: started in a way the app
 * accepts, or that of an anonymous user the caller has asked for.
 */
export declare function allowed(context: Pick<RequestContext, 'auth' | 'accepted'>, options: GuardOptions | undefined): Auth | null;
/**
 * The signed-in user, or null when nobody is signed in. A session started in
 * a way the app does not accept counts as nobody, and so does an anonymous
 * user unless `allowAnonymous` is set. Null also while Supabase cannot say
 * who this is: `authUnavailable()` tells when that is why.
 */
export declare function optionalUser(options?: GuardOptions): Auth | null;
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
export declare function authUnavailable(): boolean;
/**
 * The signed-in user. Without one: a page is redirected to the login page,
 * and a remote call is answered 401. A remote call is never judged by the
 * page it says it comes from, which the caller controls. While Supabase
 * cannot say who this is, both are answered 503.
 */
export declare function requireUser(options?: GuardOptions): Auth;
