import type { Handle } from '@sveltejs/kit/hooks';
import type { GuardOptions } from './types.js';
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
export declare function protect(options: ProtectOptions): Handle;
