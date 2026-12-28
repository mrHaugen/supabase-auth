export type SafeNextOptions = {
    /** The page to use when `next` is refused. Default `/`. */
    fallback?: string;
    /** The login page, which is never returned to. Default `/login`. */
    loginPath?: string;
};
/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself.
 */
export declare function safeNext(next: string | null | undefined, options?: SafeNextOptions): string;
/** The path and query of a request, without the marks SvelteKit adds to a form post. */
export declare function pageOf(url: URL): string;
/** The login page, remembering `page` when it is one to return to. */
export declare function loginUrl(loginPath: string, page: string | null): string;
