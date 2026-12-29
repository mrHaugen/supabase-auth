// A request under a fake clock, answered without the speed of the machine
// showing on that clock.
//
// The tests that fake the clock still do real work: the fake Supabase signs
// tokens and supabase-js checks them with real cryptography, which takes the
// time the machine needs. A loop that moves the fake clock a step for every
// turn it waits lets the clock run on meanwhile, and the slower the machine,
// the more time the test sees pass. Here the clock stands still while
// anything is being worked out, and moves only when the request waits for a
// timer: then straight to that timer. What is measured is the sum of what
// the code under test chose to wait.
import { vi } from 'vitest';

/** The real work a request waits for: the operations of Web Crypto, which run outside the event loop. */
const WORK = ['sign', 'verify', 'digest', 'importKey', 'exportKey', 'generateKey'] as const;

/**
 * How many turns of the event loop nothing may be worked out before the
 * request is taken to wait for the clock. Code that waits for nothing but
 * promises needs one; the rest is room for what a `Request` and a `Response`
 * take to hand over a body. The number of turns does not depend on the machine.
 */
const QUIET_TURNS = 25;
/** The turns a request may stand without work and without a timer before the test gives it up. */
const STUCK_TURNS = 5000;

const turn = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Lets the time pass until the request is answered, and tells how long it
 * waited on the clock. Needs `vi.useFakeTimers()` with `setTimeout` and
 * `Date` faked and `setImmediate` real.
 */
export async function answered<T extends object>(
	pending: Promise<T>,
	{ limit = 120_000 }: { limit?: number } = {}
): Promise<T & { waited: number }> {
	const subtle = Object.getPrototypeOf(crypto.subtle) as Record<string, (...args: unknown[]) => Promise<unknown>>;
	const originals = WORK.map((name) => [name, subtle[name]!] as const);
	let atWork = 0;
	for (const [name, original] of originals) {
		subtle[name] = function (this: unknown, ...args: unknown[]) {
			atWork += 1;
			return original.apply(this, args).finally(() => (atWork -= 1));
		};
	}

	const started = Date.now();
	let done = false;
	const settled = pending.finally(() => (done = true));
	settled.catch(() => {});
	try {
		let quiet = 0;
		while (!done) {
			await turn();
			if (atWork > 0) quiet = 0;
			else quiet += 1;
			if (quiet < QUIET_TURNS) continue;
			if (vi.getTimerCount() === 0) {
				if (quiet > STUCK_TURNS) throw new Error('the request waits for nothing: no work and no timer');
				continue;
			}
			await vi.advanceTimersToNextTimerAsync();
			quiet = 0;
			if (Date.now() - started > limit) {
				throw new Error(`the request was not answered in ${limit / 1000} seconds on the clock`);
			}
		}
	} finally {
		for (const [name, original] of originals) subtle[name] = original;
	}
	return { ...(await settled), waited: Date.now() - started };
}
