import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/env';

/**
 * How the session cookies are set: on this host only (no Domain), sent on
 * navigation to the site but not on requests from other sites, over https
 * outside dev, and hidden from scripts unless the app has a browser client.
 * @supabase/ssr defaults to `httpOnly: false`; these options override it.
 */
export function sessionCookieOptions(browserClient: boolean) {
	return { path: '/', sameSite: 'lax' as const, secure: !dev, httpOnly: !browserClient };
}

const isAuthCookie = (name: string) => name.startsWith('sb-');

/** Whether the request carries a Supabase cookie at all. */
export function hasAuthCookie(cookies: Cookies): boolean {
	return cookies.getAll().some(({ name }) => isAuthCookie(name));
}

/**
 * Removes the session from this browser without asking Supabase: every `sb-`
 * cookie, so the parts of a long token (`….0`, `….1`) and a left-over code
 * verifier go too.
 */
export function clearAuthCookies(cookies: Cookies, browserClient: boolean): void {
	for (const { name } of cookies.getAll()) {
		if (isAuthCookie(name)) cookies.delete(name, sessionCookieOptions(browserClient));
	}
}

// The hint cookie a website on the root domain can read to show «Go to the
// app». It holds no token and no personal data, and gives no access.

const HINT = 'signed_in';
const ONE_YEAR = 60 * 60 * 24 * 365;

export type SiteHint = { domain?: string };

const hintOptions = (hint: SiteHint) => ({
	path: '/',
	domain: hint.domain,
	sameSite: 'lax' as const,
	secure: !dev,
	httpOnly: false
});

/** Whether the hint cookie says someone is signed in. A hint only: it proves nothing. */
export function isSignedInHint(cookies: Cookies): boolean {
	return cookies.get(HINT) === '1';
}

export function setSiteHint(cookies: Cookies, hint: SiteHint | null): void {
	if (hint) cookies.set(HINT, '1', { ...hintOptions(hint), maxAge: ONE_YEAR });
}

export function clearSiteHint(cookies: Cookies, hint: SiteHint | null): void {
	if (hint && cookies.get(HINT) !== undefined) cookies.delete(HINT, hintOptions(hint));
}
