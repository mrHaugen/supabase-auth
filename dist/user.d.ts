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
 * who this is.
 */
export declare function optionalUser(options?: GuardOptions): Auth | null;
/**
 * The signed-in user. Without one: a page is redirected to the login page,
 * and a remote call is answered 401. A remote call is never judged by the
 * page it says it comes from, which the caller controls. While Supabase
 * cannot say who this is, both are answered 503.
 */
export declare function requireUser(options?: GuardOptions): Auth;
