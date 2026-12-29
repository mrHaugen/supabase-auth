// The load of the root `+layout.ts`, for apps with `browserClient: true`:
//
//   export const load = browserClient<Database>({ url, publishableKey });
//
// and for an app with a schema of its own, which names it in the type and in
// the option:
//
//   export const load = browserClient<Database, 'shop'>({ url, publishableKey, schema: 'shop' });
//
// It makes the Supabase client in the browser only, where it reads the
// session from the cookies itself. On the server `supabase` is null: use
// `locals.supabase` there. This file is the only part of the package a
// browser loads, and it knows the publishable key alone.
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { browser } from '$app/env';
import { sessionCookieOptions } from './cookies.js';
import type { DefaultSchema, SchemaOf, UnnamedSchema } from './database.js';

export type BrowserClientOptions<SchemaName extends string = string> = {
	/** The address of the Supabase project. */
	url: string;
	/** The publishable key. Never the secret key: this runs in the browser. */
	publishableKey: string;
	/**
	 * The schema the client reads and calls functions in: the one the app
	 * named on `supabaseAuth()`. Default `public`.
	 */
	schema?: SchemaName;
};

/** Who is signed in, as page data: what the load of `./layout-server` gives. */
export type LayoutUser = { id: string; email: string | null };

type LoadEvent<Data> = { data: Data; depends: (...dependencies: `${string}:${string}`[]) => void };
type Load<Data, Client> = (event: LoadEvent<Data>) => Data & { supabase: Client | null };
type ServerData = { user: LayoutUser | null };

/**
 * `Data` is what the root `+layout.server.ts` gives. Leave it out when that
 * file exports the load of this package, as the README shows: pages then know
 * the type of `user` in their data. An app whose server load gives more names its type:
 * `browserClient<Database, LayoutServerData>(…)`.
 *
 * An app with a schema of its own names it, in the type and in the option:
 * `browserClient<Database, 'shop'>({ …, schema: 'shop' })`, and with data of
 * its own `browserClient<Database, 'shop', LayoutServerData>(…)`.
 */
export function browserClient<
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
	Database = any,
	Data extends Record<string, unknown> = ServerData
>(
	options: BrowserClientOptions<UnnamedSchema<Database>>
): Load<Data, SupabaseClient<Database, DefaultSchema<Database>>>;
export function browserClient<
	Database,
	SchemaName extends SchemaOf<Database>,
	Data extends Record<string, unknown> = ServerData
>(options: BrowserClientOptions<SchemaName> & { schema: SchemaName }): Load<Data, SupabaseClient<Database, SchemaName>>;
export function browserClient(options: BrowserClientOptions): Load<Record<string, unknown>, SupabaseClient> {
	// SvelteKit reads the type of page data off this function as it is
	// exported, so it says what it returns without the help of its caller.
	return function load(event) {
		// `invalidate('supabase:auth')` reruns the layout loads after a sign-in or sign-out in the browser.
		event.depends('supabase:auth');
		const supabase = browser
			? (createBrowserClient(options.url, options.publishableKey, {
					db: { schema: options.schema || 'public' },
					// As the server sets them, `Secure` included: the client in the
					// browser writes the cookies again each time it refreshes the token.
					cookieOptions: sessionCookieOptions(true)
				}) as SupabaseClient)
			: null;
		return { ...event.data, supabase };
	};
}
