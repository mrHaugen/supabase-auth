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
export declare class LockUnavailable extends Error {
    constructor(reason: string);
}
export type SecretApi = ReturnType<typeof createSecretApi>;
export declare function createSecretApi(url: string, secretKey: string): {
    /** Counts an attempt, atomically, before the code is tried. */
    attempt(email: string): Promise<LockAttempt>;
    /** Gives back an attempt Supabase never judged. */
    release(email: string): Promise<void>;
    /** Forgets the attempts of an address after a correct code. */
    clear(email: string): Promise<void>;
    /** When the address is locked until, or null when it is not locked. */
    lockedUntil(email: string): Promise<Date | null>;
    /**
     * Replaces the one-time code of an address without sending an email, so
     * the code someone was guessing at stops working, and returns the new
     * one. Only for an address that has a user: for an unknown address
     * Supabase would create one.
     */
    replaceCode(email: string): Promise<string | null>;
};
