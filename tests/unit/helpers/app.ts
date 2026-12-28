// Runs the package's hook around a piece of server code, as SvelteKit would.
import type { Handle } from '@sveltejs/kit/hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { supabaseAuth, type Auth, type SupabaseAuthOptions } from '../../../src/index.ts';
import { withEvent } from '../stubs/app-server.ts';
import { createEvent } from './fake-event.ts';
import { PUBLISHABLE_KEY, SECRET_KEY, SUPABASE_URL } from './fake-supabase.ts';

export function makeHandle(options: Partial<SupabaseAuthOptions> = {}): Handle {
	return supabaseAuth({
		url: SUPABASE_URL,
		publishableKey: PUBLISHABLE_KEY,
		secretKey: SECRET_KEY,
		...options
	});
}

type Outcome<T> = {
	event: RequestEvent;
	auth: Auth | null;
	written: ReturnType<typeof createEvent>['written'];
	jar: ReturnType<typeof createEvent>['jar'];
	response: Response | undefined;
	result: T | undefined;
	/** What the code inside threw: a redirect, an HTTP error, or a bug. */
	thrown: unknown;
};

/**
 * Hooks in a row, as `sequence` from @sveltejs/kit/hooks runs them. The real
 * one needs SvelteKit's own request store; the e2e tests use it.
 */
export function sequence(...handlers: Handle[]): Handle {
	return ({ event, resolve }) => {
		const run = (index: number, current: RequestEvent): ReturnType<Handle> => {
			const handler = handlers[index];
			if (!handler) return resolve(current);
			return handler({ event: current, resolve: async (next) => run(index + 1, next) });
		};
		return run(0, event);
	};
}

/**
 * One request through `handle`. `inside` runs where a load, an action or a
 * remote function would, with the request event in place.
 */
export async function request<T = undefined>(
	handle: Handle,
	input: Parameters<typeof createEvent>[0] = {},
	inside?: (event: RequestEvent) => T | Promise<T>,
	respond: () => Response = () => new Response('ok')
): Promise<Outcome<T>> {
	const { event, written, jar } = createEvent(input);
	const outcome: Outcome<T> = {
		event,
		auth: null,
		written,
		jar,
		response: undefined,
		result: undefined,
		thrown: undefined
	};
	try {
		outcome.response = await handle({
			event,
			resolve: async (resolved) => {
				outcome.auth = (resolved.locals as { auth: Auth | null }).auth;
				if (inside) {
					try {
						outcome.result = await withEvent(resolved, () => inside(resolved));
					} catch (error) {
						outcome.thrown = error;
					}
				}
				return respond();
			}
		});
	} catch (error) {
		outcome.thrown = error;
	}
	return outcome;
}
