// The load of the root `+layout.ts`, for apps with `browserClient: true`:
//
//   export const load = browserClient<Database>({ url, publishableKey });
//
// It makes the Supabase client in the browser only, where it reads the
// session from the cookies itself. On the server `supabase` is null: use
// `locals.supabase` there. This file is the only part of the package a
// browser loads, and it knows the publishable key alone.
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { browser } from '$app/env';
import { sessionCookieOptions } from './cookies.js';

export type BrowserClientOptions = {
	/** The address of the Supabase project. */
	url: string;
	/** The publishable key. Never the secret key: this runs in the browser. */
	publishableKey: string;
};

/** Who is signed in, as page data: what the load of `./layout-server` gives. */
export type LayoutUser = { id: string; email: string | null };

type LoadEvent<Data> = { data: Data; depends: (...dependencies: `${string}:${string}`[]) => void };

/**
 * `Data` is what the root `+layout.server.ts` gives. Leave it out when that
 * file exports the load of this package, as the README shows: pages then know
 * the type of `user` in their data. An app whose server load gives more names its type:
 * `browserClient<Database, LayoutServerData>(…)`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
export function browserClient<Database = any, Data extends Record<string, unknown> = { user: LayoutUser | null }>(
	options: BrowserClientOptions
) {
	// SvelteKit reads the type of page data off this function as it is
	// exported, so it says what it returns without the help of its caller.
	return function load(event: LoadEvent<Data>): Data & { supabase: SupabaseClient<Database> | null } {
		// `invalidate('supabase:auth')` reruns the layout loads after a sign-in or sign-out in the browser.
		event.depends('supabase:auth');
		const supabase = browser
			? (createBrowserClient<Database>(options.url, options.publishableKey, {
					// As the server sets them, `Secure` included: the client in the
					// browser writes the cookies again each time it refreshes the token.
					cookieOptions: sessionCookieOptions(true)
				}) as SupabaseClient<Database>)
			: null;
		return { ...event.data, supabase };
	};
}
