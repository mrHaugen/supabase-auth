// The load of the root `+layout.ts`, for apps with `browserClient: true`:
//
//   export const load = browserClient<Database>({ url, publishableKey });
//
// It makes the Supabase client in the browser only, where it reads the
// session from the cookies itself. On the server `supabase` is null: use
// `locals.supabase` there. This file is the only part of the package a
// browser loads, and it knows the publishable key alone.
import { createBrowserClient } from '@supabase/ssr';
import { browser } from '$app/env';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the default of supabase-js itself
export function browserClient(options) {
    return function load(event) {
        // `invalidate('supabase:auth')` reruns the layout loads after a sign-in or sign-out in the browser.
        event.depends('supabase:auth');
        const supabase = browser
            ? createBrowserClient(options.url, options.publishableKey)
            : null;
        return { ...event.data, supabase };
    };
}
