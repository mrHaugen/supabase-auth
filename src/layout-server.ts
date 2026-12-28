// The load of the root `+layout.server.ts`:
//
//   export { load } from '@mrhaugen/supabase-auth/layout-server';
//
// It gives the page who is signed in and nothing more: no cookie and no
// token ever goes into page data.
import type { LayoutUser } from './layout.js';
import { optionalUser } from './user.js';

export type { LayoutUser };

type ServerLoadEvent = { depends: (...dependencies: string[]) => void };

export function load(event: ServerLoadEvent): { user: LayoutUser | null } {
	// `invalidate('supabase:auth')` asks the server again who is signed in.
	event.depends('supabase:auth');
	const auth = optionalUser();
	return { user: auth ? { id: auth.userId, email: auth.email } : null };
}
