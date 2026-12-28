import { command, form, query } from '$app/server';
import { requireUser } from './user.js';
const isSchema = (value) => typeof value === 'object' && value !== null && '~standard' in value;
/**
 * `query`, `command` and `form` for functions that need a sign-in. Each one
 * checks by itself, before it looks at the argument and before the function
 * runs, and answers a remote call 401.
 *
 * ```ts
 * export const { query: authedQuery, command: authedCommand, form: authedForm } = authed();
 * ```
 */
export function authed(options) {
    /* eslint-disable @typescript-eslint/no-explicit-any -- the factories of SvelteKit have many shapes */
    const guard = (factory) => (...args) => {
        const guarded = args.map((arg) => {
            // The function itself.
            if (typeof arg === 'function') {
                return (...inner) => {
                    requireUser(options);
                    return arg(...inner);
                };
            }
            // The schema: nothing is said about the argument to someone not signed in.
            if (isSchema(arg)) {
                return {
                    '~standard': {
                        ...arg['~standard'],
                        validate: (...inner) => {
                            requireUser(options);
                            return arg['~standard'].validate(...inner);
                        }
                    }
                };
            }
            return arg;
        });
        return factory(...guarded);
    };
    /* eslint-enable @typescript-eslint/no-explicit-any */
    return {
        query: Object.assign(guard(query), {
            batch: guard(query.batch),
            live: guard(query.live)
        }),
        command: guard(command),
        form: guard(form)
    };
}
