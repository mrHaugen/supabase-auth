import { json } from '@sveltejs/kit';

// Tells which schema `locals.supabase` reads, for the tests: the function
// `graphql` is in the schema `graphql_public` of every Supabase project, and
// in no other. It is found only by a client that calls functions there.
export async function GET({ locals }) {
	const { error } = await locals.supabase.rpc('graphql', { query: '{ __typename }' });
	return json({ found: !error, code: error?.code ?? null });
}
