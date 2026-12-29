import { expect, test } from './fixtures.ts';

// An app names the schema `locals.supabase` reads. The stack has two schemas
// in its API, `public` and `graphql_public`, and one of the apps under test
// runs with the second as its own (`playwright.config.ts`). lock.spec.ts runs
// against that app too: the lock is in `public` whatever the app's schema is.
test.describe('the schema of the app', () => {
	test('`locals.supabase` calls functions in the schema the app named, `public` when it named none', async ({
		request,
		schema
	}) => {
		const answer = await (await request.get('/api/schema')).json();

		if (schema === 'graphql_public') expect(answer).toEqual({ found: true, code: null });
		// PostgREST: no such function in the schema that was asked.
		else expect(answer).toEqual({ found: false, code: 'PGRST202' });
	});
});
