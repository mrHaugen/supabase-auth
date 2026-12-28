import type { SupabaseClient } from '@supabase/supabase-js';
/** Who a request is, from the verified claims of its access token. */
export type Auth = {
    readonly userId: string;
    /** Null for a user without an email address, such as an anonymous one. */
    readonly email: string | null;
    /** When the user last proved who they are, or null when the token does not say. */
    readonly signedInAt: Date | null;
    /** How: `otp`, `password`, `oauth`, `anonymous`, … or null when the token does not say. */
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
 */
export type AuthLocals<Database = any> = {
    /** The Supabase client of this request: the publishable key and the user's session. */
    supabase: SupabaseClient<Database>;
    /** Null when nobody is signed in. */
    auth: Auth | null;
};
export type SupabaseAuthOptions = {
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
};
export type GuardOptions = {
    /** Let anonymous users (`signInAnonymously`) through. Default `false`. */
    allowAnonymous?: boolean;
};
/** Who may get a code: everyone, only users that exist, or the app's own list. */
export type NewUsers = 'all' | 'invited' | ((email: string) => boolean | Promise<boolean>);
