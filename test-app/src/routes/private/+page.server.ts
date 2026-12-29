import { requireUser } from '@mrhaugen/supabase-auth';

// A page outside the groups of `protect` that asks for the user in its load:
// a visitor is sent to the login page, and while Supabase cannot say who this
// is, the 503 is shown with `+error.svelte`.
export const load = () => ({ email: requireUser().email });
