import { error, redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { getContext } from './context.js';
import { clearAuthCookies, clearSiteHint } from './cookies.js';
import type { AuthLocals } from './types.js';

/** How long Supabase gets to answer before the browser is signed out anyway. */
const PATIENCE = 3000;

/**
 * Ends the session of the request at Supabase, and waits no longer than
 * `PATIENCE` for it. It never throws: when Supabase does not answer, the
 * session ends when its tokens run out, and the caller removes the cookies.
 */
export async function endSession(supabase: AuthLocals['supabase']): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			// `local`: this session, not the user's other devices.
			supabase.auth.signOut({ scope: 'local' }),
			new Promise((resolve) => (timer = setTimeout(resolve, PATIENCE)))
		]);
	} catch {
		// Supabase could not be reached.
	} finally {
		clearTimeout(timer);
	}
}

export type SignOutOptions = {
	/** Where to go afterwards. Default `/`. */
	to?: string;
};

/**
 * Signs the user out: ends this session at Supabase and deletes every `sb-`
 * cookie, also when Supabase does not answer. Only for a POST, so a link or
 * an image on another page cannot do it.
 *
 * ```ts
 * export const signOutForm = form(signOut({ to: '/' }));
 * ```
 */
export function signOut(options: SignOutOptions = {}) {
	return async (): Promise<never> => {
		const event = getRequestEvent();
		const context = getContext(event);
		if (event.request.method !== 'POST') error(405, 'Method Not Allowed');

		await endSession((event.locals as AuthLocals).supabase);
		clearAuthCookies(event.cookies, context.browserClient);
		clearSiteHint(event.cookies, context.siteHint);
		redirect(303, options.to ?? '/');
	};
}
