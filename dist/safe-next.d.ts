import type { AllowNext } from './types.js';
export type SafeNextOptions = {
    /** The page to use when `next` is refused. Default `/`. */
    fallback?: string;
    /**
     * The login page, which is never returned to. Default: the `loginPath` of
     * `supabaseAuth()`, read from the request, and `/login` outside one.
     */
    loginPath?: string;
};
/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself. The app's rule is asked
 * last, about a path that passed everything else: it can refuse more, never
 * let more through.
 */
export declare function nextOr(next: string | null | undefined, fallback: string, loginPath: string, allowNext: AllowNext | null): string;
/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself, and never a path the
 * `allowNext` of `supabaseAuth()` refuses. That rule and the `loginPath` of
 * the hook are read from the request: call this where SvelteKit knows the
 * request (a load, an action, a remote function, a hook after
 * `supabaseAuth()`).
 */
export declare function safeNext(next: string | null | undefined, options?: SafeNextOptions): string;
/** The path and query of a request, without the marks SvelteKit adds to a form post. */
export declare function pageOf(url: URL): string;
/** The login page, remembering `page` when it is one to return to. */
export declare function loginUrl(loginPath: string, page: string | null, allowNext: AllowNext | null): string;
