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
