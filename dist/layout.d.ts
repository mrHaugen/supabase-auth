import type { SupabaseClient } from '@supabase/supabase-js';
export type BrowserClientOptions = {
    /** The address of the Supabase project. */
    url: string;
    /** The publishable key. Never the secret key: this runs in the browser. */
    publishableKey: string;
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
/**
 * `Data` is what the root `+layout.server.ts` gives. Leave it out when that
 * file exports the load of this package, as the README shows: pages then know
 * the type of `user` in their data. An app whose server load gives more names its type:
 * `browserClient<Database, LayoutServerData>(…)`.
 */
export declare function browserClient<Database = any, Data extends Record<string, unknown> = {
    user: LayoutUser | null;
}>(options: BrowserClientOptions): (event: LoadEvent<Data>) => Data & {
    supabase: SupabaseClient<Database> | null;
};
export {};
