// The load of the root `+layout.server.ts`:
//
//   export { load } from '@mrhaugen/supabase-auth/layout-server';
//
// It gives the page who is signed in and nothing more: no cookie and no
// token ever goes into page data.
import { optionalUser } from './user.js';

export type LayoutUser = { id: string; email: string | null };

export function load(): { user: LayoutUser | null } {
	const auth = optionalUser();
	return { user: auth ? { id: auth.userId, email: auth.email } : null };
}
