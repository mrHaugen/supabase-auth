// Runs around the whole end-to-end run: the tests remove the users they
// make (see `cleanUp` in fixtures.ts), so the local stack does not fill up.
// A user that is left when the run is over fails it.
import { createClient } from '@supabase/supabase-js';
import { readStackEnv } from '../../scripts/stack-env.mjs';

async function userIds(): Promise<Set<string>> {
	const env = readStackEnv();
	const admin = createClient(env.API_URL, env.SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
	const ids = new Set<string>();
	for (let page = 1; ; page += 1) {
		const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
		if (error) throw error;
		for (const user of data.users) ids.add(user.id);
		if (data.users.length < 1000) return ids;
	}
}

export default async function leftoverUsers() {
	const before = await userIds();
	return async () => {
		const left = [...(await userIds())].filter((id) => !before.has(id));
		if (left.length > 0) {
			throw new Error(`${left.length} users the tests made are still in the local stack: they must clean up.`);
		}
	};
}
