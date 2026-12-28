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

export type BrowserClientOptions = {
	/** The address of the Supabase project. */
	url: string;
	/** The publishable key. Never the secret key: this runs in the browser. */
	publishableKey: string;
};

type LoadEvent<Data> = { data: Data; depends: (...dependencies: `${string}:${string}`[]) => void };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
export function browserClient<Database = any>(options: BrowserClientOptions) {
	return function load<Data extends Record<string, unknown> | null>(
		event: LoadEvent<Data>
	): Data & { supabase: SupabaseClient<Database> | null } {
		// `invalidate('supabase:auth')` reruns the layout loads after a sign-in or sign-out in the browser.
		event.depends('supabase:auth');
		const supabase = browser
			? (createBrowserClient<Database>(options.url, options.publishableKey) as SupabaseClient<Database>)
			: null;
		return { ...(event.data as Data), supabase };
	};
}
