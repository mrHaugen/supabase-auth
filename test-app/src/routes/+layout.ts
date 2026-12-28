import { browserClient } from '@mrhaugen/supabase-auth/layout';
import { PUBLIC_BROWSER_CLIENT, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import type { LayoutLoad } from './$types';

// Only an app with `browserClient: true` needs this file. The test app runs
// both ways from one build, so it asks the environment.
const withClient = browserClient({ url: PUBLIC_SUPABASE_URL, publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY });

export const load: LayoutLoad = (event) =>
	PUBLIC_BROWSER_CLIENT ? withClient(event) : { ...event.data, supabase: null };
