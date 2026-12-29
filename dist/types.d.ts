import type { SupabaseClient } from '@supabase/supabase-js';
import type { DefaultSchema, SchemaOf } from './database.js';
/** Who a request is, from the verified claims of its access token. */
export type Auth = {
    readonly userId: string;
    /** Null for a user without an email address, such as an anonymous one. */
    readonly email: string | null;
    /** When the user last proved who they are, or null when the token does not say. */
    readonly signedInAt: Date | null;
    /**
     * How: `otp`, `password`, `oauth`, `anonymous`, … or null when the token
     * does not say. This is what the token says, also for a session the guards
     * treat as nobody (see `allowSignInWith`).
     */
    readonly signedInWith: string | null;
    readonly isAnonymous: boolean;
};
/**
 * What `supabaseAuth()` puts on `event.locals`. Extend `App.Locals` with it:
 *
 * ```ts
 * declare global {
 * 	namespace App {
 * 		interface Locals extends AuthLocals<Database> {}
 * 	}
 * }
 * ```
 *
 * An app with a schema of its own (`supabaseAuth({ schema })`) names it here
 * too, and `from()` and `rpc()` know its tables and functions:
 * `AuthLocals<Database, 'shop'>`.
 */
export type AuthLocals<Database = any, SchemaName extends SchemaOf<Database> = DefaultSchema<Database>> = {
    /**
     * The Supabase client of this request: the publishable key and the session
     * in the cookies, also when the guards treat that session as nobody. It
     * reads the schema the app named on the hook, `public` when it named none.
     */
    supabase: SupabaseClient<Database, SchemaName>;
    /**
     * What the verified token says, or null without one. Ask `requireUser()` or
     * `optionalUser()` whether someone is signed in: they also know which
     * sessions count. Null also for a token Supabase granted to an OAuth
     * client, which is never a sign-in of this browser.
     */
    auth: Auth | null;
};
export type SupabaseAuthOptions<SchemaName extends string = string> = {
    /** The address of the Supabase project. */
    url: string;
    /** The publishable key (`sb_publishable_…`), or the legacy anon key. */
    publishableKey: string;
    /**
     * The secret key (`sb_secret_…`). Used on the server for the sign-in lock
     * and for replacing a one-time code, nothing else.
     */
    secretKey: string;
    /**
     * The schema `locals.supabase` reads and calls functions in, for an app
     * that keeps its tables in a schema of its own, as apps that share a
     * project do. Default `public`. The schema must be among those the
     * project's API exposes. Name it in the types too:
     * `AuthLocals<Database, 'shop'>`.
     *
     * The sign-in lock is not the app's: its functions are in `public` and are
     * called there, whatever is named here.
     */
    schema?: SchemaName;
    /**
     * `true` when the app also makes a Supabase client in the browser: the
     * session cookies are then readable by scripts. Default `false`: httpOnly.
     */
    browserClient?: boolean;
    /**
     * Sets the cookie `signed_in=1` while someone is signed in, for a website
     * on `domain` to read. It holds no token and gives no access. Leave
     * `domain` out for a cookie on this host only.
     */
    siteHint?: {
        domain?: string;
    };
    /** The path of the login page. Default `/login`. */
    loginPath?: string;
    /**
     * Ways to sign in that count besides those that prove the person reads the
     * mail of the address, named as Supabase names them in the `amr` claim of
     * the token: `['password', 'oauth']`. `'any'` lets every way count, except
     * a token granted to an OAuth client (`client_id`, `oauth_provider/…`),
     * which nothing lets in.
     *
     * By default only a session started with something Supabase sent to the
     * address counts: a one-time code or a link from an email. A session
     * started another way is valid at Supabase and `locals.auth` shows it, but
     * `protect`, `requireUser()`, `optionalUser()` and `authed()` treat it as
     * nobody.
     */
    allowSignInWith?: 'any' | readonly string[];
    /**
     * Which paths a `next` may lead to after a sign-in, for an app with paths
     * a fresh sign-in must not be sent to, such as an endpoint that redirects
     * to another site: `(path) => !path.startsWith('/oauth/')`. `verifyCode`,
     * `safeNext`, `protect` and `requireUser` all follow it.
     *
     * It is asked about a path `safeNext` would take, as the site routes it:
     * `/a/../oauth/x/` and `/%6Fauth/x` are both asked as `/oauth/x`, without
     * query or fragment. Only the answer `true` allows the path, so it can
     * refuse more than `safeNext` does, never less. Default: no further limit.
     */
    allowNext?: AllowNext;
};
/** Whether a `next` may lead to this path. See `allowNext` of `supabaseAuth()`. */
export type AllowNext = (path: string) => boolean;
export type GuardOptions = {
    /** Let anonymous users (`signInAnonymously`) through. Default `false`. */
    allowAnonymous?: boolean;
};
/** Who may get a code: everyone, only users that exist, or the app's own list. */
export type NewUsers = 'all' | 'invited' | ((email: string) => boolean | Promise<boolean>);
