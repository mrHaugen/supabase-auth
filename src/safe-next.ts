// Where a visitor goes after signing in. `next` travels in the address of the
// login page, so anyone can write one: this function alone decides which are
// taken, and everything that redirects to a `next` goes through it.

/** Never fetched: it only shows whether a value stays on the site that reads it. */
const SITE = 'https://site.invalid';
const LONGEST = 2000;

export type SafeNextOptions = {
	/** The page to use when `next` is refused. Default `/`. */
	fallback?: string;
	/** The login page, which is never returned to. Default `/login`. */
	loginPath?: string;
};

/** A browser drops tabs and newlines from an address before it reads it. */
const withoutTabsAndNewlines = (value: string) => value.replace(/[\t\n\r]/g, '');

/** Other control characters and backslashes have no place in a path; a browser reads `\` as `/`. */
const isPlain = (value: string) => [...value].every((char) => char !== '\\' && char > '\x1f' && char !== '\x7f');

/** One leading slash: `//host` and `/\host` are other sites to a browser. */
const startsOnThisSite = (value: string) => value.startsWith('/') && !value.startsWith('//');

function isLoginPage(pathname: string, loginPath: string): boolean {
	let decoded: string;
	try {
		decoded = decodeURI(pathname);
	} catch {
		return true; // not a path this site can have; refuse it
	}
	const path = decoded.length > 1 ? decoded.replace(/\/+$/, '') : decoded;
	return path === loginPath || path.startsWith(`${loginPath}/`);
}

/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself.
 */
export function safeNext(next: string | null | undefined, options: SafeNextOptions = {}): string {
	const fallback = options.fallback ?? '/';
	if (typeof next !== 'string' || next.length > LONGEST) return fallback;

	const value = withoutTabsAndNewlines(next);
	if (!startsOnThisSite(value) || !isPlain(value)) return fallback;

	// Read as a browser reads it, so that "/a/../logout" is what it leads to.
	const url = URL.parse(value, SITE);
	if (!url || url.origin !== SITE) return fallback;

	// "/a/..//evil.example" is "//evil.example" once read: check again.
	const path = url.pathname + url.search + url.hash;
	if (!startsOnThisSite(path)) return fallback;
	if (isLoginPage(url.pathname, options.loginPath ?? '/login')) return fallback;
	return path;
}

/** The path and query of a request, without the marks SvelteKit adds to a form post. */
export function pageOf(url: URL): string {
	const search = new URLSearchParams(url.search);
	for (const key of [...search.keys()]) {
		if (key.startsWith('/')) search.delete(key);
	}
	const query = search.toString();
	return url.pathname + (query ? `?${query}` : '');
}

/** The login page, remembering `page` when it is one to return to. */
export function loginUrl(loginPath: string, page: string | null): string {
	const next = safeNext(page, { fallback: '', loginPath });
	return next ? `${loginPath}?next=${encodeURIComponent(next)}` : loginPath;
}
