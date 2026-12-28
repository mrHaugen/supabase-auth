// Stands in for SvelteKit's `$app/server` in unit tests: the request event
// comes from AsyncLocalStorage, and the remote function factories validate the
// argument and then call the handler, as SvelteKit does.
import { AsyncLocalStorage } from 'node:async_hooks';

type Schema = { '~standard': { validate: (value: unknown) => unknown } };
type Handler = (...args: unknown[]) => unknown;

const storage = new AsyncLocalStorage<unknown>();

export function getRequestEvent(): unknown {
	const event = storage.getStore();
	if (!event) throw new Error('getRequestEvent() outside a request');
	return event;
}

export function withEvent<T>(event: unknown, fn: () => T): T {
	return storage.run(event, fn);
}

export class ValidationFailed extends Error {
	status = 400;
}

function remote(type: string) {
	return (validateOrFn: Schema | 'unchecked' | Handler, maybeFn?: Handler) => {
		const fn = (maybeFn ?? validateOrFn) as Handler;
		const schema = maybeFn && validateOrFn !== 'unchecked' ? (validateOrFn as Schema) : null;
		const run = async (arg?: unknown) => {
			if (schema) {
				const result = (await schema['~standard'].validate(arg)) as {
					issues?: unknown[];
					value?: unknown;
				};
				if (result.issues) throw new ValidationFailed('validation failed');
				arg = result.value;
			}
			return fn(arg);
		};
		return Object.assign(run, { __: { type } });
	};
}

export const query = Object.assign(remote('query'), {
	batch: remote('query_batch'),
	live: remote('query_live')
});
export const command = remote('command');
export const form = remote('form');
