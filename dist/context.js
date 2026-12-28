// Keyed by `event.locals`: SvelteKit hands remote functions a copy of the
// event, but always the same `locals` object.
const contexts = new WeakMap();
export function setContext(event, context) {
    contexts.set(event.locals, context);
}
export function getContext(event) {
    const context = contexts.get(event.locals);
    if (!context) {
        throw new Error('@mrhaugen/supabase-auth: supabaseAuth() has not run for this request. ' +
            'Put it first in the `handle` of src/hooks.server.ts.');
    }
    return context;
}
