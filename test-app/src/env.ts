import { defineEnvVars } from '@sveltejs/kit/env';

// Read when the server starts, so one build serves every test setup. Empty
// is allowed, so the app builds without a Supabase stack.
export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: { public: true, schema: (value) => value ?? '' },
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: { public: true, schema: (value) => value ?? '' },
	SUPABASE_SECRET_KEY: { schema: (value) => value ?? '' },
	/** `true`: the app also makes a Supabase client in the browser. */
	PUBLIC_BROWSER_CLIENT: { public: true, schema: (value) => value === 'true' },
	/** The schema the app keeps its tables in. Default `public`. */
	APP_SCHEMA: { schema: (value) => value || 'public' },
	/** Who may get a code: `invited` (the default), `all`, or `list` for the app's own list. */
	NEW_USERS: { schema: (value) => value ?? 'invited' }
});
