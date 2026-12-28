import { command, form, query } from '$app/server';
import type { GuardOptions } from './types.js';
/**
 * `query`, `command` and `form` for functions that need a sign-in. Each one
 * checks by itself, before it looks at the argument and before the function
 * runs, and answers a remote call 401.
 *
 * ```ts
 * export const { query: authedQuery, command: authedCommand, form: authedForm } = authed();
 * ```
 */
export declare function authed(options?: GuardOptions): {
    query: typeof query;
    command: typeof command;
    form: typeof form;
};
