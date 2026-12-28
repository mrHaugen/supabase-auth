export type TestStack = {
    /** The address of the local Supabase stack. */
    supabaseUrl: string;
    publishableKey: string;
    secretKey: string;
};
export type SignInOptions = TestStack & {
    /** The address of the app under test, where the cookies belong. */
    baseURL: string;
    /** `true` when the app runs with `browserClient: true`. Default `false`. */
    browserClient?: boolean;
};
type Cookie = {
    name: string;
    value: string;
    url: string;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Lax';
};
/** What the helpers need of Playwright's `BrowserContext`. */
export type CookieContext = {
    addCookies(cookies: Cookie[]): Promise<void>;
};
/**
 * A one-time code for the address, as if it had come by email. It replaces
 * any code sent before. An address without a user gets one.
 */
export declare function oneTimeCode(stack: TestStack, email: string): Promise<string>;
/**
 * Signs `email` in without going through the login page: the browser context
 * gets the session cookies the app would have set. Returns the session, for
 * tests that need the user's id or tokens.
 */
export declare function signIn(context: CookieContext, options: SignInOptions & {
    email: string;
}): Promise<import("@supabase/supabase-js").AuthSession>;
/** Gives the browser context an anonymous session (`signInAnonymously`), to test that it is refused. */
export declare function signInAnonymously(context: CookieContext, options: SignInOptions): Promise<import("@supabase/supabase-js").AuthSession>;
/**
 * Gives the browser context a session started with a password, to test that
 * it is refused. The user must exist with that password
 * (`auth.admin.createUser({ email, password, email_confirm: true })`).
 */
export declare function signInWithPassword(context: CookieContext, options: SignInOptions & {
    email: string;
    password: string;
}): Promise<import("@supabase/supabase-js").AuthSession>;
export {};
