// What the hook knows about a request, kept beside `event.locals` and not on
// it: the helpers read the identity the hook verified, whatever other code
// has put on `locals` since, and nothing here can end up in page data.
import type { RequestEvent } from '@sveltejs/kit';
import type { SiteHint } from './cookies.js';
import type { SecretApi } from './secret.js';
import type { AllowNext, Auth } from './types.js';

export type RequestContext = {
	readonly url: string;
	readonly publishableKey: string;
	readonly browserClient: boolean;
	readonly siteHint: SiteHint | null;
	readonly loginPath: string;
	/** The app's rule for where a `next` may lead, or null without one. */
	readonly allowNext: AllowNext | null;
	readonly secret: SecretApi;
	/** What the verified token says, whether the session counts or not. */
	readonly auth: Auth | null;
	/** Whether the way the session was started is one the app accepts. */
	readonly accepted: boolean;
	/** True when Supabase could not say who this is: nobody is let in, nobody is signed out. */
	readonly unavailable: boolean;
	/** The status a remote call was refused with, so the hook can answer with it too. */
	refusedRemoteCall: false | 401 | 503;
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
