import { authUnavailable, optionalUser } from '@mrhaugen/supabase-auth';
import { error, json } from '@sveltejs/kit';

// `protect` covers pages, and `requireUser()` would redirect here: an
// endpoint asks `optionalUser()` and answers for itself, 401 for a visitor
// and 503 while Supabase cannot say who is asking.
export function GET() {
	const user = optionalUser();
	if (!user) error(authUnavailable() ? 503 : 401);
	return json({ email: user.email });
}
