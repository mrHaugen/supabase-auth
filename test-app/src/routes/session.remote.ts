import { authUnavailable, optionalUser, signOut } from '@mrhaugen/supabase-auth';
import { form, query } from '$app/server';

export const signOutForm = form(signOut({ to: '/' }));

/** Open to everyone: the address of whoever asks, or null. */
export const whoAmI = query(() => optionalUser()?.email ?? null);

/** Open to everyone: whether Supabase could not say who asks, which `whoAmI` answers with null too. */
export const cannotSay = query(() => authUnavailable());
