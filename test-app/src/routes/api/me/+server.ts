import { optionalUser } from '@mrhaugen/supabase-auth';
import { error, json } from '@sveltejs/kit';

// `protect` covers pages, and `requireUser()` would redirect here: an
// endpoint asks `optionalUser()` and answers 401 itself.
export function GET() {
	const user = optionalUser();
	if (!user) error(401, 'Unauthorized');
	return json({ email: user.email });
}
