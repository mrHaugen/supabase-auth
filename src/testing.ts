// Helpers for end-to-end tests with Playwright against a LOCAL Supabase
// stack. They run in the test process, never in an app's server, and need
// the secret key of the local stack to fetch a one-time code without reading
// email.
//
//   import { signIn } from '@mrhaugen/supabase-auth/testing';
//   await signIn(page.context(), { ...stack, baseURL, email: 'kari@example.com' });
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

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
export type CookieContext = { addCookies(cookies: Cookie[]): Promise<void> };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function assertLocal(supabaseUrl: string): void {
	if (!LOCAL_HOSTS.has(new URL(supabaseUrl).hostname)) {
		throw new Error('@mrhaugen/supabase-auth/testing only runs against a local Supabase stack.');
	}
}

function admin(stack: TestStack) {
	assertLocal(stack.supabaseUrl);
	return createClient(stack.supabaseUrl, stack.secretKey, {
		auth: { persistSession: false, autoRefreshToken: false }
	}).auth.admin;
}

/**
 * A one-time code for the address, as if it had come by email. It replaces
 * any code sent before. An address without a user gets one.
 */
export async function oneTimeCode(stack: TestStack, email: string): Promise<string> {
	const { data, error } = await admin(stack).generateLink({ type: 'magiclink', email });
	const code = data.properties?.email_otp;
	if (error || !code) throw new Error(`No one-time code for ${email}: ${error?.message ?? 'none given'}`);
	return code;
}

/** A Supabase client that keeps its session as the cookies the app's server would set. */
function cookieClient(options: SignInOptions) {
	assertLocal(options.supabaseUrl);
	const cookies = new Map<string, string>();
	const client = createServerClient(options.supabaseUrl, options.publishableKey, {
		cookies: {
			getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
			setAll: (all) => {
				for (const { name, value } of all) {
					if (value) cookies.set(name, value);
					else cookies.delete(name);
				}
			}
		}
	});
	const give = (context: CookieContext) =>
		context.addCookies(
			[...cookies].map(([name, value]) => ({
				name,
				value,
				url: options.baseURL,
				httpOnly: options.browserClient !== true,
				secure: options.baseURL.startsWith('https:'),
				sameSite: 'Lax' as const
			}))
		);
	return { client, give };
}

/**
 * Signs `email` in without going through the login page: the browser context
 * gets the session cookies the app would have set. Returns the session, for
 * tests that need the user's id or tokens.
 */
export async function signIn(context: CookieContext, options: SignInOptions & { email: string }) {
	const { client, give } = cookieClient(options);
	const code = await oneTimeCode(options, options.email);
	const { data, error } = await client.auth.verifyOtp({ email: options.email, token: code, type: 'email' });
	if (error || !data.session) throw new Error(`Could not sign in ${options.email}: ${error?.message}`);
	await give(context);
	return data.session;
}

/** Gives the browser context an anonymous session (`signInAnonymously`), to test that it is refused. */
export async function signInAnonymously(context: CookieContext, options: SignInOptions) {
	const { client, give } = cookieClient(options);
	const { data, error } = await client.auth.signInAnonymously();
	if (error || !data.session) throw new Error(`Could not sign in anonymously: ${error?.message}`);
	await give(context);
	return data.session;
}

/**
 * Gives the browser context a session started with a password, to test that
 * it is refused. The user must exist with that password
 * (`auth.admin.createUser({ email, password, email_confirm: true })`).
 */
export async function signInWithPassword(
	context: CookieContext,
	options: SignInOptions & { email: string; password: string }
) {
	const { client, give } = cookieClient(options);
	const { data, error } = await client.auth.signInWithPassword({ email: options.email, password: options.password });
	if (error || !data.session) throw new Error(`Could not sign in ${options.email} with a password: ${error?.message}`);
	await give(context);
	return data.session;
}
