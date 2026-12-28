import { createServerClient } from '@supabase/ssr';
import { setContext } from './context.js';
import { clearSiteHint, hasAuthCookie, isSignedInHint, sessionCookieOptions } from './cookies.js';
import { createSecretApi } from './secret.js';
/**
 * The ways to start a session that take something Supabase sent to the
 * address, as Supabase Auth names them in the `amr` claim. `otp` is a code
 * typed in or a link followed from an email; a link followed in a PKCE flow
 * is named after the email it came in. A refreshed token keeps the claim of
 * the token before it.
 */
const PROVES_MAILBOX = ['otp', 'magiclink', 'email/signup', 'invite', 'recovery', 'email_change'];
/** Every way the token says its session was signed in: the methods of its `amr` claim. */
function signInMethods(amr) {
    const methods = [];
    for (const entry of Array.isArray(amr) ? amr : []) {
        if (typeof entry === 'string')
            methods.push(entry);
        else if (typeof entry?.method === 'string')
            methods.push(entry.method);
    }
    return methods;
}
/** The sign-in the token tells of: the latest entry of its `amr` claim. */
function lastSignIn(amr) {
    let at = null;
    let method = null;
    for (const entry of Array.isArray(amr) ? amr : []) {
        if (typeof entry === 'string') {
            method ??= entry;
        }
        else if (typeof entry?.method === 'string' && typeof entry.timestamp === 'number') {
            if (at === null || entry.timestamp > at) {
                at = entry.timestamp;
                method = entry.method;
            }
        }
    }
    return { signedInAt: at === null ? null : new Date(at * 1000), signedInWith: method };
}
function authOf(claims) {
    if (typeof claims.sub !== 'string' || claims.sub === '')
        return null;
    return Object.freeze({
        userId: claims.sub,
        email: typeof claims.email === 'string' && claims.email !== '' ? claims.email : null,
        ...lastSignIn(claims.amr),
        isAnonymous: claims.is_anonymous === true
    });
}
/**
 * Who the request is, from the signature of its access token. getClaims()
 * checks the token against the project's public keys (or asks Supabase when
 * the project signs with a shared secret) and refreshes a token that has run
 * out. What the cookie says about the user is never read. Anything that goes
 * wrong means nobody is signed in.
 */
async function identify(supabase, event) {
    if (!hasAuthCookie(event.cookies))
        return null;
    try {
        const { data, error } = await supabase.auth.getClaims();
        return error || !data ? null : data.claims;
    }
    catch {
        return null;
    }
}
/** The response with a header set, also when its headers cannot be changed. */
function withHeader(response, name, value) {
    try {
        response.headers.set(name, value);
        return response;
    }
    catch {
        const headers = new Headers(response.headers);
        headers.set(name, value);
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers
        });
    }
}
/**
 * SvelteKit answers a failed remote call with HTTP 200 and the error in the
 * body. When the call was refused for want of a sign-in, the status says so
 * too. The body is unchanged, and SvelteKit's client reads it the same way.
 */
async function withUnauthorizedStatus(response) {
    if (response.status !== 200)
        return response;
    const body = await response.text();
    let refused = false;
    try {
        const parsed = JSON.parse(body);
        refused = parsed?.type === 'error' && parsed.error?.status === 401;
    }
    catch {
        // not the answer of a remote call: left as it is
    }
    return new Response(body, {
        status: refused ? 401 : response.status,
        statusText: refused ? 'Unauthorized' : response.statusText,
        headers: response.headers
    });
}
/**
 * The hook that answers «who is this, and are they signed in». Put it first
 * in `handle`. It sets `locals.supabase`, the Supabase client of the request,
 * and `locals.auth`, the verified identity or null.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
export function supabaseAuth(options) {
    const { url, publishableKey } = options;
    const browserClient = options.browserClient === true;
    const siteHint = options.siteHint ?? null;
    const loginPath = options.loginPath ?? '/login';
    const allowSignInWith = options.allowSignInWith ?? [];
    /** Whether a session started with these methods counts as a sign-in to this app. */
    const accepts = (methods) => allowSignInWith === 'any' ||
        methods.some((method) => PROVES_MAILBOX.includes(method) || allowSignInWith.includes(method));
    const cookieOptions = sessionCookieOptions.bind(null, browserClient);
    const secret = createSecretApi(url, options.secretKey);
    return async ({ event, resolve }) => {
        if (!url || !publishableKey) {
            throw new Error('@mrhaugen/supabase-auth: `url` and `publishableKey` must be set');
        }
        let wroteSessionCookie = false;
        const supabase = createServerClient(url, publishableKey, {
            cookieOptions: cookieOptions(),
            cookies: {
                getAll: () => event.cookies.getAll(),
                setAll: (cookies) => {
                    for (const { name, value, options: fromSupabase } of cookies) {
                        // Ours last, and never a Domain: the session stays on this host.
                        event.cookies.set(name, value, { ...fromSupabase, ...cookieOptions(), domain: undefined });
                    }
                    wroteSessionCookie ||= cookies.length > 0;
                }
            }
        });
        const claims = await identify(supabase, event);
        const auth = claims && authOf(claims);
        const accepted = auth !== null && accepts(signInMethods(claims?.amr));
        const locals = event.locals;
        locals.supabase = supabase;
        locals.auth = auth;
        const context = {
            url,
            publishableKey,
            browserClient,
            siteHint,
            loginPath,
            secret,
            auth,
            accepted,
            refusedRemoteCall: false
        };
        setContext(event, context);
        // A hint left behind by a session that has ended, or beside one that does not count.
        const signedIn = auth !== null && (accepted || auth.isAnonymous);
        if (!signedIn && siteHint && isSignedInHint(event.cookies))
            clearSiteHint(event.cookies, siteHint);
        let response = await resolve(event);
        // A response that carries a session cookie is for this browser alone.
        // (A redirect thrown by a later hook does not come this way; SvelteKit
        // answers it itself, with a status no shared cache keeps.)
        if (wroteSessionCookie)
            response = withHeader(response, 'cache-control', 'private, no-store');
        if (context.refusedRemoteCall && event.isRemoteRequest) {
            response = await withUnauthorizedStatus(response);
        }
        return response;
    };
}
