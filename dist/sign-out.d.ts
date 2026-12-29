import type { AuthLocals } from './types.js';
/**
 * Ends the session of the request at Supabase, and waits no longer than
 * `PATIENCE` for it. It never throws: when Supabase does not answer, the
 * session ends when its tokens run out, and the caller removes the cookies.
 */
export declare function endSession(supabase: AuthLocals['supabase']): Promise<void>;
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
export declare function signOut(options?: SignOutOptions): () => Promise<never>;
