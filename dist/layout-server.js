import { optionalUser } from './user.js';
export function load(event) {
    // `invalidate('supabase:auth')` asks the server again who is signed in.
    event.depends('supabase:auth');
    const auth = optionalUser();
    return { user: auth ? { id: auth.userId, email: auth.email } : null };
}
