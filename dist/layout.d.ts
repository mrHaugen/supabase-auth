import type { SupabaseClient } from '@supabase/supabase-js';
export type BrowserClientOptions = {
    /** The address of the Supabase project. */
    url: string;
    /** The publishable key. Never the secret key: this runs in the browser. */
    publishableKey: string;
};
type LoadEvent<Data> = {
    data: Data;
    depends: (...dependencies: `${string}:${string}`[]) => void;
};
export declare function browserClient<Database = any>(options: BrowserClientOptions): <Data extends Record<string, unknown> | null>(event: LoadEvent<Data>) => Data & {
    supabase: SupabaseClient<Database> | null;
};
export {};
