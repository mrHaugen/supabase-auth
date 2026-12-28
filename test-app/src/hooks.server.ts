import { protect, supabaseAuth } from '@mrhaugen/supabase-auth';
import { sequence } from '@sveltejs/kit/hooks';
import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { PUBLIC_BROWSER_CLIENT, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

export const handle = sequence(
	supabaseAuth({
		url: PUBLIC_SUPABASE_URL,
		publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		secretKey: SUPABASE_SECRET_KEY,
		browserClient: PUBLIC_BROWSER_CLIENT,
		// Host-only here; an app with a website on its root domain names that domain.
		siteHint: {},
		// No sign-in ends on an endpoint: a real app may have one that redirects to another site.
		allowNext: (path) => !path.startsWith('/api/')
	}),
	// Pages in (app): to /login?next=…
	protect({ groups: ['(app)'] })
);
