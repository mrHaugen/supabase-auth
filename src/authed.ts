import { command, form, query } from '$app/server';
import type { GuardOptions } from './types.js';
import { requireUser } from './user.js';

type Schema = { '~standard': { validate: (...args: unknown[]) => unknown } };

const isSchema = (value: unknown): value is Schema =>
	typeof value === 'object' && value !== null && '~standard' in value;

/**
 * `query`, `command` and `form` for functions that need a sign-in. Each one
 * checks by itself, before it looks at the argument and before the function
 * runs, and answers a remote call 401.
 *
 * ```ts
 * export const { query: authedQuery, command: authedCommand, form: authedForm } = authed();
 * ```
 */
export function authed(options?: GuardOptions): {
	query: typeof query;
	command: typeof command;
	form: typeof form;
} {
	/* eslint-disable @typescript-eslint/no-explicit-any -- the factories of SvelteKit have many shapes */
	const guard =
		(factory: (...args: any[]) => any) =>
		(...args: any[]) => {
			const guarded = args.map((arg) => {
				// The function itself.
				if (typeof arg === 'function') {
					return (...inner: unknown[]) => {
						requireUser(options);
						return arg(...inner);
					};
				}
				// The schema: nothing is said about the argument to someone not signed in.
				if (isSchema(arg)) {
					return {
						'~standard': {
							...arg['~standard'],
							validate: (...inner: unknown[]) => {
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
		}) as typeof query,
		command: guard(command) as typeof command,
		form: guard(form) as typeof form
	};
}
