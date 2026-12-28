import { optionalUser, safeNext } from '@mrhaugen/supabase-auth';
import { redirect } from '@sveltejs/kit';

// A visitor who is signed in already is sent on. `optionalUser()` answers as
// the guards do. `locals.auth` also shows a session the guards refuse: asked
// instead, it would send that visitor to a page that sends them back here.
export function load({ url }) {
	if (optionalUser()) redirect(303, safeNext(url.searchParams.get('next'), { fallback: '/app' }));
}
