import { requireUser } from '@mrhaugen/supabase-auth';

// `protect` is asked when a request reaches the server. A link inside the app
// leads to a page of this group without one, unless there is a load on the
// server: this is it, and it asks too.
export const load = () => {
	requireUser();
};
