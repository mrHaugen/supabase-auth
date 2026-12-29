// Sign-in with a one-time code by email, as two form handlers: one sends the
// code, one checks it. They answer with what happened as a word (`error`),
// never a text: the page that shows it belongs to the app.
import { createClient } from '@supabase/supabase-js';
import { redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { getRequestEvent } from '$app/server';
import { getContext, type RequestContext } from './context.js';
import { clearAuthCookies, setSiteHint } from './cookies.js';
import { logThrown } from './log.js';
import { nextOr } from './safe-next.js';
import { textFields } from './schema.js';
import { endSession } from './sign-out.js';
import type { AuthLocals, NewUsers } from './types.js';

export type SendCodeResult =
	| { ok: true; email: string }
	| { ok: false; email: string; error: 'invalidEmail' | 'tryAgain' }
	| { ok: false; email: string; error: 'locked'; minutes: number };

export type VerifyCodeResult =
	| { ok: false; email: string; error: 'invalidEmail' | 'invalidCode' | 'wrongCode' | 'notAllowed' | 'tryAgain' }
	| { ok: false; email: string; error: 'locked'; minutes: number };

export type SendCodeOptions = {
	/**
	 * Who may get a code. `'all'`: every address, and a new user is made for a
	 * new one. `'invited'`: only addresses that already have a user. A
	 * function: the app's own list; an address it accepts gets a user.
	 */
	newUsers: NewUsers;
	/**
	 * The least time, in milliseconds, before the form answers `{ ok: true }`.
	 * Default 1500. An address that gets no code is answered at once and one
	 * that gets an email later; held to the same time, the two look alike.
	 * Set it above what Supabase takes to send an email. With
	 * `newUsers: 'all'` everyone gets a code and nothing is held back.
	 */
	answerAfter?: number;
};

export type VerifyCodeOptions = {
	/** Where to go after sign-in when the address of the login page names no `next`. Default `/`. */
	afterLogin?: string;
	/**
	 * The same list as in `sendCode`, when it is a function: asked again after
	 * a correct code, since a code can also be sent by another app that shares
	 * the Supabase project.
	 */
	newUsers?: NewUsers;
	/**
	 * The app's last word on a user, for an access list keyed on the user id:
	 * asked after a correct code, with the user of the token Supabase answered
	 * with. Anything but `true` ends the session just made and answers
	 * `notAllowed`; if it throws, the same and `tryAgain`. Not asked for a
	 * wrong code, so it tells nothing to someone who cannot read the mail.
	 * The code is used up either way: after `tryAgain` here the visitor needs
	 * a new one. The log names the error it threw, never its message.
	 */
	allow?: (user: SignedIn) => boolean | Promise<boolean>;
};

/** Who a correct code signed in. */
export type SignedIn = { userId: string; email: string };

type AuthError = { status?: number; code?: string; message?: string };

const failed = <E extends string>(email: string, error: E) => ({ ok: false as const, email, error });

function parseEmail(value: string): string | null {
	const email = value.trim().toLowerCase();
	return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Six to ten digits, as Supabase can be set to send; spaces are allowed while typing. */
function parseCode(value: string): string | null {
	const code = value.replace(/\s/g, '');
	return /^\d{6,10}$/.test(code) ? code : null;
}

const minutesUntil = (time: Date) => Math.max(1, Math.ceil((time.getTime() - Date.now()) / 60_000));

/** Supabase was not reached, or its gateway could not pass the request on. */
function notReached(error: AuthError): boolean {
	return !error.status || error.status === 502 || error.status === 503 || error.status === 504;
}

/** Supabase looked at the code and refused it; not a rate limit, not a failure of its own. */
function judgedWrong(error: AuthError): boolean {
	return Boolean(error.status) && error.status! >= 400 && error.status! < 500 && error.status !== 429;
}

/** The default of `answerAfter`. */
const ANSWER_AFTER = 1500;

/** Resolves when the clock of the process shows `time` (as `performance.now()` counts), at once if it has. */
async function until(time: number): Promise<void> {
	const wait = Math.ceil(time - performance.now());
	if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Whether the code may be written in the server's log: in dev, and only against a local Supabase. */
function showsCodeInLog(supabaseUrl: string): boolean {
	if (!dev) return false;
	try {
		return LOCAL_HOSTS.has(new URL(supabaseUrl).hostname);
	} catch {
		return false;
	}
}

/**
 * A client with the publishable key and no session, for sending the code.
 * @supabase/ssr always uses the PKCE flow, which would leave a code-verifier
 * cookie behind that a one-time code never needs.
 */
function sessionless(context: RequestContext) {
	return createClient(context.url, context.publishableKey, {
		auth: { persistSession: false, autoRefreshToken: false, flowType: 'implicit' }
	});
}

/** Says that something of the package's own failed. What the app's functions throw goes to `logThrown`. */
function log(message: string, error: unknown): void {
	const reason = error instanceof Error ? error.message : String((error as AuthError)?.code ?? error);
	console.error(`[supabase-auth] ${message}: ${reason}`);
}

/**
 * Says in the server's log that Supabase sent no code, with its error code
 * and status. Never its message, which can name the address.
 */
function warnNotSent(error: AuthError): void {
	const code = /^[a-z0-9_]{1,64}$/i.test(error.code ?? '') ? error.code : 'unknown';
	console.warn(`[supabase-auth] no code was sent: ${code} (${error.status || 'not reached'})`);
}

/**
 * Whether the whole project has sent all the email it may this hour. Auth
 * answers 429 `over_email_send_rate_limit` for this and for the wait between
 * two emails to one address; only the message tells them apart:
 * «email rate limit exceeded» against «For security purposes, you can only
 * request this after 19 seconds.» (Auth 2.197).
 */
function projectEmailLimit(error: AuthError): boolean {
	return (
		error.status === 429 &&
		error.code === 'over_email_send_rate_limit' &&
		/^email rate limit exceeded\.?$/i.test(error.message?.trim() ?? '')
	);
}

/**
 * Who the code signed in, from the signature of the access token Supabase
 * answered with: the same reading the hook gives every later request.
 */
async function whoSignedIn(
	supabase: AuthLocals['supabase'],
	token: string | undefined,
	typed: string
): Promise<SignedIn> {
	if (!token) throw new Error('Supabase answered without a session');
	const { data, error } = await supabase.auth.getClaims(token);
	if (error) throw error;
	const { sub, email } = data?.claims ?? {};
	if (typeof sub !== 'string' || sub === '') throw new Error('the token names no user');
	return { userId: sub, email: typeof email === 'string' && email !== '' ? email : typed };
}

/**
 * Sends a one-time code. The answer is the same whether a code went out or
 * not, so the page does not tell who has an account: `{ ok: true }` for an
 * address that is unknown, not on the app's list, or rate limited. When
 * Supabase refuses to send, the server logs a warning with its error code.
 *
 * `tryAgain` is answered when Supabase cannot be reached, and, with
 * `newUsers: 'all'`, when the whole project has reached its email limit:
 * neither tells anything about the address. With a function as `newUsers`
 * only an address on the list is sent to Supabase, so an outage there is
 * answered `{ ok: true }` too, at the same time, and logged.
 *
 * Unless everyone gets a code (`newUsers: 'all'`), `{ ok: true }` is answered
 * no sooner than `answerAfter` (1500 ms) after the form came in, so the time
 * does not tell either.
 *
 * ```ts
 * export const requestCode = form(sendCode.schema, sendCode({ newUsers: 'invited' }));
 * ```
 */
export function sendCode(options: SendCodeOptions) {
	const { newUsers } = options;
	const asked = options.answerAfter;
	// A value that is no time gives the default, never an answer at once.
	const held = typeof asked === 'number' && Number.isFinite(asked) && asked >= 0 ? asked : ANSWER_AFTER;
	const answerAfter = newUsers === 'all' ? 0 : held;

	const send = async (data: { email: string }): Promise<SendCodeResult> => {
		const context = getContext(getRequestEvent());
		const email = parseEmail(data.email);
		if (!email) return failed(data.email, 'invalidEmail');
		const sent = { ok: true as const, email };

		// A locked address gets no new code: it could not be used anyway. The
		// lock counts attempts for any address, so it tells nothing of accounts.
		try {
			const lockedUntil = await context.secret.lockedUntil(email);
			if (lockedUntil) return { ...failed(email, 'locked'), minutes: minutesUntil(lockedUntil) };
		} catch (error) {
			log('sending a code was refused', error);
			return failed(email, 'tryAgain');
		}

		if (typeof newUsers === 'function') {
			let onList: boolean;
			try {
				onList = await newUsers(email);
			} catch (error) {
				logThrown('newUsers', error);
				return failed(email, 'tryAgain');
			}
			if (!onList) return sent;
		}

		const { error } = await sessionless(context).auth.signInWithOtp({
			email,
			options: { shouldCreateUser: newUsers !== 'invited' }
		});
		if (error) {
			if (notReached(error)) {
				// Every address was sent to Supabase, so every address is asked to try again.
				if (typeof newUsers !== 'function') return failed(email, 'tryAgain');
				// With a list of the app's own, only an address on it gets this far:
				// `tryAgain` would say that it is on the list. It is answered as an
				// address outside the list is, and the server says no code went out.
				warnNotSent(error);
				return sent;
			}
			// An address without a user, when only users that exist get a code:
			// nothing went wrong. Everything else is worth knowing on the server.
			const noSuchUser = newUsers === 'invited' && error.code === 'otp_disabled';
			if (!noSuchUser) warnNotSent(error);
			// When everyone gets a code, the project's limit meets every address alike.
			if (newUsers === 'all' && projectEmailLimit(error)) return failed(email, 'tryAgain');
			// Anything Supabase says about this address (no such user, too many
			// codes, a failure to send) stays on the server.
			return sent;
		}

		if (showsCodeInLog(context.url)) {
			// The code Supabase just made is replaced by one the server can read.
			const code = await context.secret.replaceCode(email).catch(() => null);
			if (code) console.log(`[dev] one-time code for ${email}: ${code}`);
		}
		return sent;
	};

	return async (data: { email: string }): Promise<SendCodeResult> => {
		const started = performance.now();
		const answer = await send(data);
		// Every way to `{ ok: true }` takes the same time: no code, a code, and
		// in dev a code that was also written in the log.
		if (answer.ok) await until(started + answerAfter);
		return answer;
	};
}
sendCode.schema = textFields('email');

/**
 * Checks a one-time code and signs the user in. Five wrong codes for an
 * address lock it for 15 minutes. After a correct code it redirects to the
 * `next` of the login page's address when that is a safe path, else to
 * `afterLogin`.
 *
 * ```ts
 * export const checkCode = form(verifyCode.schema, verifyCode({ afterLogin: '/app' }));
 * ```
 */
export function verifyCode(options: VerifyCodeOptions = {}) {
	const { afterLogin = '/', newUsers, allow } = options;

	return async (data: { email: string; code: string }): Promise<VerifyCodeResult> => {
		const event = getRequestEvent();
		const context = getContext(event);
		const { supabase } = event.locals as AuthLocals;
		const email = parseEmail(data.email);
		if (!email) return failed(data.email, 'invalidEmail');
		const code = parseCode(data.code);
		if (!code) return failed(email, 'invalidCode');

		// The attempt is counted before Supabase sees the code: of many requests
		// at once, only as many as there are attempts left get to try one.
		let attempt;
		try {
			attempt = await context.secret.attempt(email);
		} catch (error) {
			log('a sign-in was refused', error);
			return failed(email, 'tryAgain');
		}
		if (!attempt.allowed) {
			return { ...failed(email, 'locked'), minutes: minutesUntil(attempt.lockedUntil ?? new Date()) };
		}

		const { data: answer, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });

		if (error && !judgedWrong(error)) {
			// Supabase never judged the code: the attempt is given back.
			await context.secret.release(email).catch((cause) => log('an attempt was not given back', cause));
			return failed(email, 'tryAgain');
		}

		if (error) {
			if (!attempt.locks) return failed(email, 'wrongCode');
			// The fifth wrong code. The code someone was guessing at stops working.
			if (attempt.replaceCode) {
				await context.secret.replaceCode(email).catch((cause) => log('a code was not replaced', cause));
			}
			return { ...failed(email, 'locked'), minutes: minutesUntil(attempt.lockedUntil ?? new Date()) };
		}

		// A stale count only makes the lock stricter, so a failure here does not stop the sign-in.
		await context.secret.clear(email).catch((cause) => log('the attempts were not cleared', cause));

		// An account exists, which never means access: the session just made is ended.
		// Supabase gets as long to answer as in `signOut()`; the cookies go either way.
		const refuse = async (verdict: boolean | null) => {
			await endSession(supabase);
			clearAuthCookies(event.cookies, context.browserClient);
			return failed(email, verdict === null ? 'tryAgain' : 'notAllowed');
		};

		if (typeof newUsers === 'function') {
			const onList = await Promise.resolve(email)
				.then(newUsers)
				.catch((cause) => (logThrown('newUsers', cause), null));
			if (onList !== true) return refuse(onList);
		}

		if (allow) {
			const user = await whoSignedIn(supabase, answer.session?.access_token, email).catch(
				(cause) => (log('a correct code named no user', cause), null)
			);
			const allowed =
				user &&
				(await Promise.resolve(user)
					.then(allow)
					.catch((cause) => (logThrown('allow', cause), null)));
			if (allowed !== true) return refuse(allowed);
		}

		setSiteHint(event.cookies, context.siteHint);
		let next: string | null = null;
		try {
			next = event.url.searchParams.get('next');
		} catch {
			// no page to read it from
		}
		redirect(303, nextOr(next, afterLogin, context.loginPath, context.allowNext));
	};
}
verifyCode.schema = textFields('email', 'code');
