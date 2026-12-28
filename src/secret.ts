// The only module that holds the secret key. It does two things with it: the
// sign-in lock (four database functions only `service_role` may run) and
// replacing the one-time code of an address. It never reads or writes other
// data. tests/unit/secret-key.guard.test.ts keeps it that way.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** What the lock answered when an attempt was counted. */
export type LockAttempt = {
	/** False when the address is locked: the code must not be tried. */
	allowed: boolean;
	lockedUntil: Date | null;
	/** True when this attempt is the fifth: a wrong code now leaves the address locked. */
	locks: boolean;
	/** True when the lock was set and the address has a user whose code can be replaced. */
	replaceCode: boolean;
};

/** The lock could not be read or written. The caller refuses the sign-in. */
export class LockUnavailable extends Error {
	constructor(reason: string) {
		super(`the sign-in lock is unavailable: ${reason}`);
		this.name = 'LockUnavailable';
	}
}

export type SecretApi = ReturnType<typeof createSecretApi>;

export function createSecretApi(url: string, secretKey: string) {
	let client: SupabaseClient | undefined;

	function admin(): SupabaseClient {
		if (!url || !secretKey) throw new LockUnavailable('the secret key is not set');
		return (client ??= createClient(url, secretKey, {
			auth: { persistSession: false, autoRefreshToken: false }
		}));
	}

	const date = (value: unknown) => (typeof value === 'string' ? new Date(value) : null);

	async function lock(name: string, email: string): Promise<unknown> {
		let result;
		try {
			result = await admin().rpc(name, { p_email: email });
		} catch (error) {
			if (error instanceof LockUnavailable) throw error;
			throw new LockUnavailable(`${name} could not be reached`);
		}
		if (result.error) {
			throw new LockUnavailable(`${name} failed (${result.error.code || result.status})`);
		}
		return result.data;
	}

	return {
		/** Counts an attempt, atomically, before the code is tried. */
		async attempt(email: string): Promise<LockAttempt> {
			const data = (await lock('mrhaugen_auth_attempt', email)) as Record<string, unknown> | null;
			if (typeof data?.allowed !== 'boolean') {
				throw new LockUnavailable('mrhaugen_auth_attempt gave no answer');
			}
			return {
				allowed: data.allowed,
				lockedUntil: date(data.locked_until),
				locks: data.locks === true,
				replaceCode: data.replace_code === true
			};
		},

		/** Gives back an attempt Supabase never judged. */
		async release(email: string): Promise<void> {
			await lock('mrhaugen_auth_release', email);
		},

		/** Forgets the attempts of an address after a correct code. */
		async clear(email: string): Promise<void> {
			await lock('mrhaugen_auth_clear', email);
		},

		/** When the address is locked until, or null when it is not locked. */
		async lockedUntil(email: string): Promise<Date | null> {
			return date(await lock('mrhaugen_auth_locked_until', email));
		},

		/**
		 * Replaces the one-time code of an address without sending an email, so
		 * the code someone was guessing at stops working, and returns the new
		 * one. Only for an address that has a user: for an unknown address
		 * Supabase would create one.
		 */
		async replaceCode(email: string): Promise<string | null> {
			const failed = (error: { code?: string; status?: number }) =>
				new Error(`replacing the one-time code failed (${error.code ?? error.status})`);

			const { data, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email });
			if (error) throw failed(error);

			// A user who has not confirmed the address was sent the code of the
			// confirmation email, which Auth keeps apart from the one just
			// replaced. A sign-up link replaces that one. Auth wants a password
			// with it: for a user that exists it is never set, and nobody keeps
			// it. For a user who has confirmed, Auth says the address is taken,
			// and there is no such code to replace.
			const password = `Aa1!${crypto.randomUUID()}`;
			const confirmation = await admin().auth.admin.generateLink({ type: 'signup', email, password });
			if (confirmation.error && confirmation.error.code !== 'email_exists') throw failed(confirmation.error);

			return data.properties?.email_otp ?? null;
		}
	};
}
