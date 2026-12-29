// The load of the root `+layout.ts`, for apps with `browserClient: true`:
//
//   export const load = browserClient<Database>({ url, publishableKey });
//
// and for an app with a schema of its own, which names it in the type and in
// the option:
//
//   export const load = browserClient<Database, 'shop'>({ url, publishableKey, schema: 'shop' });
//
// It makes the Supabase client in the browser only, where it reads the
// session from the cookies itself. On the server `supabase` is null: use
// `locals.supabase` there. This file is the only part of the package a
// browser loads, and it knows the publishable key alone.
import { createBrowserClient } from '@supabase/ssr';
import { browser } from '$app/env';
import { sessionCookieOptions } from './cookies.js';
export function browserClient(options) {
    // SvelteKit reads the type of page data off this function as it is
    // exported, so it says what it returns without the help of its caller.
    return function load(event) {
        // `invalidate('supabase:auth')` reruns the layout loads after a sign-in or sign-out in the browser.
        event.depends('supabase:auth');
        const supabase = browser
            ? createBrowserClient(options.url, options.publishableKey, {
                db: { schema: options.schema || 'public' },
                // As the server sets them, `Secure` included: the client in the
                // browser writes the cookies again each time it refreshes the token.
                cookieOptions: sessionCookieOptions(true)
            })
            : null;
        return { ...event.data, supabase };
    };
}
