// The two login forms, called the way SvelteKit calls a remote form.
import { isRedirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { sendCode, verifyCode } from '../../../src/index.ts';
import { makeHandle, request } from './app.ts';

type SendOptions = Parameters<typeof sendCode>[0];
type VerifyOptions = Parameters<typeof verifyCode>[0];

export async function send(
	email: string,
	options: SendOptions = { newUsers: 'invited' },
	handle: Handle = makeHandle()
) {
	const outcome = await request(handle, { url: 'https://app.test/login', method: 'POST' }, () =>
		// No test waits for the answer, unless it asks for the wait.
		sendCode({ answerAfter: 0, ...options })({ email })
	);
	if (outcome.thrown) throw outcome.thrown;
	return outcome.result!;
}

export async function verify(
	email: string,
	code: string,
	options: VerifyOptions = { afterLogin: '/app' },
	input: { url?: string; handle?: Handle; cookies?: { name: string; value: string }[] } = {}
) {
	const outcome = await request(
		input.handle ?? makeHandle(),
		{ url: input.url ?? 'https://app.test/login', method: 'POST', cookies: input.cookies },
		() => verifyCode(options)({ email, code })
	);
	if (outcome.thrown && !isRedirect(outcome.thrown)) throw outcome.thrown;
	return {
		...outcome,
		redirectedTo: isRedirect(outcome.thrown) ? outcome.thrown.location : null
	};
}
