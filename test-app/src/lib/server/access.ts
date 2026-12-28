import type { NewUsers } from '@mrhaugen/supabase-auth';
import { NEW_USERS } from '$app/env/private';

// Who may sign in to this app. With `list` it is the app's own list: here,
// everyone except addresses that start with `refused`.
const onList = (email: string) => !email.startsWith('refused');

export const newUsers: NewUsers = NEW_USERS === 'list' ? onList : NEW_USERS === 'all' ? 'all' : 'invited';
