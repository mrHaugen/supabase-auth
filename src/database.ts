// The schemas of the app's `Database` type, read as supabase-js reads them.
// Types only, for the server and for the browser's part alike.

/** The names of the schemas of `Database`. */
export type SchemaOf<Database> = string & keyof Omit<Database, '__InternalSupabase'>;

/** The schema of an app that names none: `public`, as supabase-js has it. */
export type DefaultSchema<Database> = 'public' extends keyof Omit<Database, '__InternalSupabase'>
	? 'public'
	: SchemaOf<Database>;

/**
 * What the option `schema` may be for an app that names no schema in its
 * types: `public`, or any name at all when the app has no `Database` type,
 * where the client is not typed by schema anyway.
 */
export type UnnamedSchema<Database> = 0 extends 1 & Database ? string : DefaultSchema<Database>;
