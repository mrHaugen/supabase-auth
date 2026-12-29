import type { SupabaseClient } from '@supabase/supabase-js';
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
export type LayoutUser = {
    id: string;
    email: string | null;
};
type LoadEvent<Data> = {
    data: Data;
    depends: (...dependencies: `${string}:${string}`[]) => void;
};
type Load<Data, Client> = (event: LoadEvent<Data>) => Data & {
    supabase: Client | null;
};
type ServerData = {
    user: LayoutUser | null;
};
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
export declare function browserClient<Database = any, Data extends Record<string, unknown> = ServerData>(options: BrowserClientOptions<UnnamedSchema<Database>>): Load<Data, SupabaseClient<Database, DefaultSchema<Database>>>;
export declare function browserClient<Database, SchemaName extends SchemaOf<Database>, Data extends Record<string, unknown> = ServerData>(options: BrowserClientOptions<SchemaName> & {
    schema: SchemaName;
}): Load<Data, SupabaseClient<Database, SchemaName>>;
export {};
