// What the hook knows about a request, kept beside `event.locals` and not on
// it: the helpers read the identity the hook verified, whatever other code
// has put on `locals` since, and nothing here can end up in page data.
import type { RequestEvent } from '@sveltejs/kit';
import type { SiteHint } from './cookies.js';
import type { SecretApi } from './secret.js';
import type { Auth } from './types.js';

export type RequestContext = {
	readonly url: string;
	readonly publishableKey: string;
	readonly browserClient: boolean;
	readonly siteHint: SiteHint | null;
	readonly loginPath: string;
	readonly secret: SecretApi;
	readonly auth: Auth | null;
	/** Set when a remote call was refused, so the hook can answer 401. */
	refusedRemoteCall: boolean;
};

// Keyed by `event.locals`: SvelteKit hands remote functions a copy of the
// event, but always the same `locals` object.
const contexts = new WeakMap<object, RequestContext>();

export function setContext(event: RequestEvent, context: RequestContext): void {
	contexts.set(event.locals, context);
}

export function getContext(event: RequestEvent): RequestContext {
	const context = contexts.get(event.locals);
	if (!context) {
		throw new Error(
			'@mrhaugen/supabase-auth: supabaseAuth() has not run for this request. ' +
				'Put it first in the `handle` of src/hooks.server.ts.'
		);
	}
	return context;
}
