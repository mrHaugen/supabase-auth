// A type test, checked by `pnpm check` against the package as an app installs
// it: an app with a schema of its own names it, and `from()` and `rpc()` know
// the tables and functions of that schema. Nothing here runs.
import type { AuthLocals } from '@mrhaugen/supabase-auth';
import { supabaseAuth } from '@mrhaugen/supabase-auth';
import { browserClient } from '@mrhaugen/supabase-auth/layout';
import type { SupabaseClient } from '@supabase/supabase-js';

type Table<Row> = { Row: Row; Insert: Row; Update: Partial<Row>; Relationships: [] };
type Database = {
	public: {
		Tables: { notes: Table<{ id: number; body: string }> };
		Views: Record<never, never>;
		Functions: Record<never, never>;
	};
	shop: {
		Tables: { orders: Table<{ id: number; total: number }> };
		Views: Record<never, never>;
		Functions: { next_order: { Args: { after: number }; Returns: number } };
	};
};

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const keys = { url: '', publishableKey: '' };

export function typed(locals: AuthLocals<Database, 'shop'>, publicLocals: AuthLocals<Database>) {
	const orders = locals.supabase.from('orders').select('id, total');
	const next = locals.supabase.rpc('next_order', { after: 1 });
	// @ts-expect-error -- `notes` is a table of `public`, not of the app's schema
	locals.supabase.from('notes');
	// @ts-expect-error -- and a client of `public` does not know the tables of `shop`
	publicLocals.supabase.from('orders');

	const load = browserClient<Database, 'shop'>({ ...keys, schema: 'shop' });
	// @ts-expect-error -- the type names a schema the option does not
	browserClient<Database, 'shop'>(keys);
	// @ts-expect-error -- not a schema of `Database`
	supabaseAuth<Database>({ ...keys, secretKey: '', schema: 'store' });

	const checks: [
		Same<Awaited<typeof orders>['data'], { id: number; total: number }[] | null>,
		Same<Awaited<typeof next>['data'], number | null>,
		Same<ReturnType<typeof load>['supabase'], SupabaseClient<Database, 'shop'> | null>,
		Same<typeof publicLocals.supabase, SupabaseClient<Database>>
	] = [true, true, true, true];
	return { orders, next, load, checks };
}
