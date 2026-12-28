import type { Cookies } from '@sveltejs/kit';
/**
 * How the session cookies are set: on this host only (no Domain), sent on
 * navigation to the site but not on requests from other sites, over https
 * outside dev, and hidden from scripts unless the app has a browser client.
 * @supabase/ssr defaults to `httpOnly: false`; these options override it.
 */
export declare function sessionCookieOptions(browserClient: boolean): {
    path: string;
    sameSite: "lax";
    secure: boolean;
    httpOnly: boolean;
};
/** Whether the request carries a Supabase cookie at all. */
export declare function hasAuthCookie(cookies: Cookies): boolean;
/**
 * Removes the session from this browser without asking Supabase: every `sb-`
 * cookie, so the parts of a long token (`….0`, `….1`) and a left-over code
 * verifier go too.
 */
export declare function clearAuthCookies(cookies: Cookies, browserClient: boolean): void;
export type SiteHint = {
    domain?: string;
};
/** Whether the hint cookie says someone is signed in. A hint only: it proves nothing. */
export declare function isSignedInHint(cookies: Cookies): boolean;
export declare function setSiteHint(cookies: Cookies, hint: SiteHint | null): void;
export declare function clearSiteHint(cookies: Cookies, hint: SiteHint | null): void;
