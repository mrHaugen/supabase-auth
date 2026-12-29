import { authUnavailable, optionalUser, protect, supabaseAuth } from '@mrhaugen/supabase-auth';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { APP_SCHEMA, SUPABASE_SECRET_KEY } from '$app/env/private';
import { PUBLIC_BROWSER_CLIENT, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

// A hook of the app's own, after `supabaseAuth()`: it reads who is signed in,
// and tells nobody from «Supabase cannot say».
const seen: Handle = ({ event, resolve }) => {
	event.setHeaders({ 'x-seen': authUnavailable() ? 'unavailable' : optionalUser() ? 'user' : 'nobody' });
	return resolve(event);
};

export const handle = sequence(
	supabaseAuth({
		url: PUBLIC_SUPABASE_URL,
		publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		secretKey: SUPABASE_SECRET_KEY,
		// The schema of the app's own tables; the lock is in `public` whatever this is.
		schema: APP_SCHEMA,
		browserClient: PUBLIC_BROWSER_CLIENT,
		// Host-only here; an app with a website on its root domain names that domain.
		siteHint: {},
		// No sign-in ends on an endpoint: a real app may have one that redirects to another site.
		allowNext: (path) => !path.startsWith('/api/')
	}),
	seen,
	// Pages in (app): to /login?next=…
	protect({ groups: ['(app)'] })
);
