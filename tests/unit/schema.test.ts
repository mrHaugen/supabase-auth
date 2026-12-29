import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { supabaseAuth, type AuthLocals } from '../../src/index.ts';
import { browserClient, type LayoutUser } from '../../src/layout.ts';
import { makeHandle, request } from './helpers/app.ts';
import {
	createFakeSupabase,
	PUBLISHABLE_KEY,
	SECRET_KEY,
	SUPABASE_URL,
	type FakeSupabase
} from './helpers/fake-supabase.ts';
import { send, verify } from './helpers/login.ts';
import { setBrowser } from './stubs/app-env.ts';

// Several apps may share a Supabase project, each with its tables in a schema
// of its own. The app names its schema once, and `locals.supabase` reads and
// calls functions there. The lock of this package is in `public`, whatever
// the app's schema is.

/** A project two apps share: one keeps its tables in `public`, the other in `shop`. */
type Database = {
	public: {
		Tables: {
			notes: {
				Row: { id: number; body: string };
				Insert: { id?: number; body: string };
				Update: { id?: number; body?: string };
				Relationships: [];
			};
		};
		Views: Record<never, never>;
		Functions: { count_notes: { Args: Record<never, never>; Returns: number } };
	};
	shop: {
		Tables: {
			orders: {
				Row: { id: number; total: number };
				Insert: { id?: number; total: number };
				Update: { id?: number; total?: number };
				Relationships: [];
			};
		};
		Views: Record<never, never>;
		Functions: { next_order: { Args: { after: number }; Returns: number } };
	};
};

const TABLE = (name: string) => `/rest/v1/${name}`;
const RPC = (name: string) => `/rest/v1/rpc/${name}`;
const LOCK = /^\/rest\/v1\/rpc\/mrhaugen_auth_/;

let fake: FakeSupabase;
beforeEach(async () => {
	fake = await createFakeSupabase();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

/** What the app's own code does with `locals.supabase` in a request: one read and one function call. */
async function reads(handle = makeHandle()) {
	const { thrown } = await request(handle, {}, async (event) => {
		const { supabase } = event.locals as AuthLocals;
		await supabase.from('orders').select('*');
		await supabase.rpc('next_order', { after: 1 });
	});
	if (thrown) throw thrown;
	return {
		table: fake.callsTo(TABLE('orders')).map((call) => call.schema),
		rpc: fake.callsTo(RPC('next_order')).map((call) => call.schema)
	};
}

describe('the schema of `locals.supabase`', () => {
	test('is `public` for an app that names none, as before', async () => {
		expect(await reads()).toEqual({ table: ['public'], rpc: ['public'] });
	});

	test('is the one the app names: its tables are read there and its functions called there', async () => {
		expect(await reads(makeHandle({ schema: 'shop' }))).toEqual({ table: ['shop'], rpc: ['shop'] });
	});

	test('a schema that is no name is `public`', async () => {
		for (const schema of ['', undefined]) {
			fake.calls.length = 0;
			expect(await reads(makeHandle({ schema })), String(schema)).toEqual({ table: ['public'], rpc: ['public'] });
		}
	});

	test('the client still carries the session of the request', async () => {
		const session = await fake.sessionFor(fake.addUser('kari@example.com'));

		const { thrown } = await request(
			makeHandle({ schema: 'shop' }),
			{ cookies: fake.cookiesFor(session) },
			async (event) => void (await (event.locals as AuthLocals).supabase.from('orders').select('*'))
		);

		expect(thrown).toBeUndefined();
		expect(fake.callsTo(TABLE('orders')).map((call) => call.authorization)).toEqual([`Bearer ${session.access_token}`]);
	});
});

describe('the lock stays in `public`, whatever the schema of the app', () => {
	const handle = () => makeHandle({ schema: 'shop' });
	const lockCalls = () => fake.calls.filter((call) => LOCK.test(call.path));
	const wrong = () => verify('kari@example.com', '000000', { afterLogin: '/app' }, { handle: handle() });

	beforeEach(() => {
		fake.addUser('kari@example.com');
	});

	test('every function of the lock is called in `public`, with the secret key', async () => {
		// Reading the lock, counting an attempt, giving one back, and clearing them.
		await send('kari@example.com', { newUsers: 'invited' }, handle());
		await wrong();
		fake.state.verify = 'unreachable';
		await wrong();
		fake.state.verify = 'ok';
		const done = await verify('kari@example.com', '123456', { afterLogin: '/app' }, { handle: handle() });

		expect(done.redirectedTo).toBe('/app');
		const names = new Set(lockCalls().map((call) => call.path.slice(RPC('').length)));
		expect(names).toEqual(
			new Set(['mrhaugen_auth_locked_until', 'mrhaugen_auth_attempt', 'mrhaugen_auth_release', 'mrhaugen_auth_clear'])
		);
		for (const call of lockCalls()) {
			expect(call.schema, call.path).toBe('public');
			expect(call.authorization, call.path).toBe(`Bearer ${SECRET_KEY}`);
		}
	});

	test('five wrong codes lock the address of an app with a schema of its own', async () => {
		const answers = [];
		for (let attempt = 1; attempt <= 6; attempt += 1) answers.push((await wrong()).result);

		expect(answers.slice(0, 4)).toEqual(Array(4).fill({ ok: false, error: 'wrongCode', email: 'kari@example.com' }));
		expect(answers[5]).toMatchObject({ ok: false, error: 'locked', minutes: 15 });
		expect(fake.lock.get('kari@example.com')?.attempts).toBe(5);
	});
});

describe('the client in the browser', () => {
	const event = { data: { user: null }, depends: () => {} };
	const options = { url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY };

	beforeEach(() => setBrowser(true));
	afterEach(() => setBrowser(false));

	test('reads `public` for an app that names no schema, as before', async () => {
		const { supabase } = browserClient(options)(event);
		await supabase!.from('orders').select('*');

		expect(fake.callsTo(TABLE('orders')).map((call) => call.schema)).toEqual(['public']);
	});

	test('reads the schema the app names, and calls functions there', async () => {
		const { supabase } = browserClient<Database, 'shop'>({ ...options, schema: 'shop' })(event);
		await supabase!.from('orders').select('*');
		await supabase!.rpc('next_order', { after: 1 });

		expect(fake.callsTo(TABLE('orders')).map((call) => call.schema)).toEqual(['shop']);
		expect(fake.callsTo(RPC('next_order')).map((call) => call.schema)).toEqual(['shop']);
	});

	test('an app without a `Database` type names its schema in the option alone', async () => {
		const { supabase } = browserClient({ ...options, schema: 'shop' })(event);
		await supabase!.from('orders').select('*');

		expect(fake.callsTo(TABLE('orders')).map((call) => call.schema)).toEqual(['shop']);
	});
});

// Checked by `pnpm check` (tsc): the types follow the schema.
describe('the types follow the schema', () => {
	type Data = { user: LayoutUser | null };
	const options = { url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, secretKey: SECRET_KEY };

	test('an app that names no schema writes what it writes today', () => {
		expectTypeOf<AuthLocals['supabase']>().toEqualTypeOf<SupabaseClient>();
		expectTypeOf<AuthLocals<Database>['supabase']>().toEqualTypeOf<SupabaseClient<Database>>();
		expectTypeOf<AuthLocals<Database>['supabase']>().toEqualTypeOf<SupabaseClient<Database, 'public'>>();

		expectTypeOf(browserClient(options)).returns.toEqualTypeOf<Data & { supabase: SupabaseClient | null }>();
		expectTypeOf(browserClient<Database>(options)).returns.toEqualTypeOf<
			Data & { supabase: SupabaseClient<Database> | null }
		>();
		expectTypeOf(browserClient<Database, { user: LayoutUser | null; team: string }>(options)).returns.toEqualTypeOf<
			{ user: LayoutUser | null; team: string } & { supabase: SupabaseClient<Database> | null }
		>();

		expectTypeOf(supabaseAuth).toBeCallableWith(options);
		expectTypeOf(supabaseAuth<Database>).toBeCallableWith(options);
		expect(browserClient(options)).toBeTypeOf('function');
	});

	test('with `Database` and the name of the schema, `from()` and `rpc()` know its tables and functions', () => {
		type Locals = AuthLocals<Database, 'shop'>;
		expectTypeOf<Locals['supabase']>().toEqualTypeOf<SupabaseClient<Database, 'shop'>>();

		const typed = (supabase: Locals['supabase'], publicClient: AuthLocals<Database>['supabase']) => {
			expectTypeOf(supabase.from('orders').select('*'))
				.resolves.toHaveProperty('data')
				.toEqualTypeOf<{ id: number; total: number }[] | null>();
			expectTypeOf(supabase.rpc('next_order', { after: 1 }))
				.resolves.toHaveProperty('data')
				.toEqualTypeOf<number | null>();
			// @ts-expect-error -- `notes` is a table of `public`, not of the app's schema
			void supabase.from('notes');
			// @ts-expect-error -- and so is the function
			void supabase.rpc('count_notes');
			// @ts-expect-error -- a client of `public` does not know the tables of `shop`
			void publicClient.from('orders');
			expectTypeOf(publicClient.from('notes').select('*'))
				.resolves.toHaveProperty('data')
				.toEqualTypeOf<{ id: number; body: string }[] | null>();
		};
		expect(typed).toBeTypeOf('function');
	});

	test('the client of the layout follows the schema too, and keeps the data of the server load', () => {
		expectTypeOf(browserClient<Database, 'shop'>({ ...options, schema: 'shop' })).returns.toEqualTypeOf<
			Data & { supabase: SupabaseClient<Database, 'shop'> | null }
		>();
		expectTypeOf(
			browserClient<Database, 'shop', { user: LayoutUser | null; team: string }>({ ...options, schema: 'shop' })
		).returns.toEqualTypeOf<
			{ user: LayoutUser | null; team: string } & { supabase: SupabaseClient<Database, 'shop'> | null }
		>();
		expect(browserClient<Database, 'shop'>({ ...options, schema: 'shop' })).toBeTypeOf('function');
	});

	test('the option takes the name of a schema of `Database`, and the types name the same one', () => {
		expectTypeOf(supabaseAuth<Database>).toBeCallableWith({ ...options, schema: 'shop' });
		expectTypeOf(supabaseAuth<Database, 'shop'>).toBeCallableWith({ ...options, schema: 'shop' });
		// Without `Database` any name goes, as with supabase-js.
		expect(supabaseAuth({ ...options, schema: 'anything' })).toBeTypeOf('function');

		const wrong = () => {
			// @ts-expect-error -- not a schema of `Database`
			supabaseAuth<Database>({ ...options, schema: 'store' });
			// @ts-expect-error -- the type names `shop`, the option another schema
			supabaseAuth<Database, 'shop'>({ ...options, schema: 'public' });
			// @ts-expect-error -- the type names `shop`: the option must name it too, or the client reads `public`
			browserClient<Database, 'shop'>(options);
			// @ts-expect-error -- the type names `shop`, the option another schema
			browserClient<Database, 'shop'>({ ...options, schema: 'public' });
			// @ts-expect-error -- the option names `shop`, the type no schema: the client would be typed for `public`
			browserClient<Database>({ ...options, schema: 'shop' });
		};
		expect(wrong).toBeTypeOf('function');
	});
});
