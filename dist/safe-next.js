// Where a visitor goes after signing in. `next` travels in the address of the
// login page, so anyone can write one: this function alone decides which are
// taken, and everything that redirects to a `next` goes through it.
import { getRequestEvent } from '$app/server';
import { getContext } from './context.js';
import { logThrown } from './log.js';
/** Never fetched: it only shows whether a value stays on the site that reads it. */
const SITE = 'https://site.invalid';
const LONGEST = 2000;
/** A browser drops tabs and newlines from an address before it reads it. */
const withoutTabsAndNewlines = (value) => value.replace(/[\t\n\r]/g, '');
/** Other control characters and backslashes have no place in a path; a browser reads `\` as `/`. */
const isPlain = (value) => [...value].every((char) => char !== '\\' && char > '\x1f' && char !== '\x7f');
/** One leading slash: `//host` and `/\host` are other sites to a browser. */
const startsOnThisSite = (value) => value.startsWith('/') && !value.startsWith('//');
/**
 * The path as the site routes it: escapes read as SvelteKit reads them (never
 * `%2F`), and no slash at the end. Null for a path the site cannot have.
 */
function routed(pathname) {
    let decoded;
    try {
        decoded = decodeURI(pathname);
    }
    catch {
        return null;
    }
    return decoded.replace(/\/+$/, '') || '/';
}
/** Whether the app's own rule takes the path. Only the answer `true` does. */
function appAllows(allowNext, path) {
    try {
        return allowNext(path) === true;
    }
    catch (error) {
        logThrown('allowNext', error);
        return false;
    }
}
/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself. The app's rule is asked
 * last, about a path that passed everything else: it can refuse more, never
 * let more through.
 */
export function nextOr(next, fallback, loginPath, allowNext) {
    if (typeof next !== 'string' || next.length > LONGEST)
        return fallback;
    const value = withoutTabsAndNewlines(next);
    if (!startsOnThisSite(value) || !isPlain(value))
        return fallback;
    // Read as a browser reads it, so that "/a/../logout" is what it leads to.
    const url = URL.parse(value, SITE);
    if (!url || url.origin !== SITE)
        return fallback;
    // "/a/..//evil.example" is "//evil.example" once read: check again.
    const path = url.pathname + url.search + url.hash;
    if (!startsOnThisSite(path))
        return fallback;
    const page = routed(url.pathname);
    if (page === null)
        return fallback;
    if (page === loginPath || page.startsWith(`${loginPath}/`))
        return fallback;
    if (allowNext && !appAllows(allowNext, page))
        return fallback;
    return path;
}
/** What the app gave `supabaseAuth()`, when this runs in a request the hook has seen. */
function ofRequest() {
    try {
        return getContext(getRequestEvent());
    }
    catch {
        return null;
    }
}
/**
 * `next` when it is a path on this site, parsed the way a browser parses it;
 * otherwise the fallback. Never the login page itself, and never a path the
 * `allowNext` of `supabaseAuth()` refuses. That rule and the `loginPath` of
 * the hook are read from the request: call this where SvelteKit knows the
 * request (a load, an action, a remote function, a hook after
 * `supabaseAuth()`).
 */
export function safeNext(next, options = {}) {
    const app = ofRequest();
    return nextOr(next, options.fallback ?? '/', options.loginPath ?? app?.loginPath ?? '/login', app?.allowNext ?? null);
}
/** The path and query of a request, without the marks SvelteKit adds to a form post. */
export function pageOf(url) {
    const search = new URLSearchParams(url.search);
    for (const key of [...search.keys()]) {
        if (key.startsWith('/'))
            search.delete(key);
    }
    const query = search.toString();
    return url.pathname + (query ? `?${query}` : '');
}
/** The login page, remembering `page` when it is one to return to. */
export function loginUrl(loginPath, page, allowNext) {
    const next = nextOr(page, '', loginPath, allowNext);
    return next ? `${loginPath}?next=${encodeURIComponent(next)}` : loginPath;
}
