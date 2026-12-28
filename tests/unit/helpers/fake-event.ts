// A SvelteKit request event for unit tests, with a cookie jar that records
// every cookie written, options included.
import type { Cookies, RequestEvent } from '@sveltejs/kit';

export type WrittenCookie = { name: string; value: string; options: Record<string, unknown> };

export function createCookies(initial: { name: string; value: string }[] = []) {
	const jar = new Map(initial.map(({ name, value }) => [name, value]));
	const written: WrittenCookie[] = [];
	const cookies = {
		get: (name: string) => jar.get(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string, options: Record<string, unknown>) => {
			written.push({ name, value, options });
			if (options.maxAge === 0) jar.delete(name);
			else jar.set(name, value);
		},
		delete: (name: string, options: Record<string, unknown>) => {
			written.push({ name, value: '', options: { ...options, maxAge: 0 } });
			jar.delete(name);
		},
		serialize: () => ''
	};
	return { cookies: cookies as unknown as Cookies, jar, written };
}

type EventInput = {
	url?: string;
	method?: string;
	routeId?: string | null;
	cookies?: { name: string; value: string }[];
	isRemoteRequest?: boolean;
	isDataRequest?: boolean;
};

export function createEvent(input: EventInput = {}) {
	const url = new URL(input.url ?? 'https://app.test/');
	const jar = createCookies(input.cookies);
	const event = {
		cookies: jar.cookies,
		locals: {},
		params: {},
		request: new Request(url, { method: input.method ?? 'GET' }),
		route: { id: input.routeId ?? null },
		url,
		isDataRequest: input.isDataRequest ?? false,
		isRemoteRequest: input.isRemoteRequest ?? false,
		isSubRequest: false,
		setHeaders: () => {}
	} as unknown as RequestEvent;
	return { event, ...jar };
}

/** As a remote `query` sees the event: reading the page throws. */
export function withoutPage(event: RequestEvent): RequestEvent {
	const derived = { ...event };
	for (const property of ['url', 'params', 'route']) {
		Object.defineProperty(derived, property, {
			enumerable: false,
			get() {
				throw new Error(`event.${property} is not available here`);
			}
		});
	}
	return derived;
}
