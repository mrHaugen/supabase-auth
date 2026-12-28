import { browserClient } from '@mrhaugen/supabase-auth/layout';
import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

// The load exported directly, as the README shows it for an app with
// `browserClient: true`. The page beside it is a type test.
export const load = browserClient({
	url: PUBLIC_SUPABASE_URL,
	publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY
});
