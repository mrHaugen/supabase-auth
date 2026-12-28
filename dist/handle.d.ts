import type { Handle } from '@sveltejs/kit/hooks';
import type { SupabaseAuthOptions } from './types.js';
/**
 * The hook that answers «who is this, and are they signed in». Put it first
 * in `handle`. It sets `locals.supabase`, the Supabase client of the request,
 * and `locals.auth`, the verified identity or null.
 */
export declare function supabaseAuth<Database = any>(options: SupabaseAuthOptions): Handle;
