import { authed } from '@mrhaugen/supabase-auth';

// The remote functions of this app that need a sign-in are made with these.
export const { query: authedQuery, command: authedCommand, form: authedForm } = authed();
