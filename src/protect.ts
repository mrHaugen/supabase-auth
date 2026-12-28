import { error, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getContext } from './context.js';
import { loginUrl, pageOf } from './safe-next.js';
import type { GuardOptions } from './types.js';
import { allowed } from './user.js';

export type ProtectOptions = GuardOptions & {
	/** Route groups that need a sign-in, as they are named in src/routes: `['(app)']`. */
	groups: string[];
};

/**
 * Sends a visitor who asks for a page in one of the groups to the login page,
 * before any `load` runs. Put it after `supabaseAuth()` in `sequence`. While
 * Supabase cannot say who the visitor is, the page is answered 503.
 *
 * It decides from the route SvelteKit matched for the address. A remote call
 * has no such route: the page it names is a header the caller writes. So
 * remote calls pass through untouched, and every remote function that needs a
 * sign-in checks for itself, with `authed()` or `requireUser()`.
 */
export function protect(options: ProtectOptions): Handle {
	const groups = new Set(options.groups);

	return async ({ event, resolve }) => {
		if (event.isRemoteRequest) return resolve(event);

		const isProtected = event.route.id?.split('/').some((segment) => groups.has(segment)) ?? false;
		if (isProtected) {
			const context = getContext(event);
			if (!allowed(context, options)) {
				// An outage is not a sign-out: the visitor may well be signed in.
				if (context.unavailable) error(503, 'Service Unavailable');
				redirect(303, loginUrl(context.loginPath, pageOf(event.url), context.allowNext));
			}
		}
		return resolve(event);
	};
}
