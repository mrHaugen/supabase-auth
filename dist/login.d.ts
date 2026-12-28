import type { NewUsers } from './types.js';
export type SendCodeResult = {
    ok: true;
    email: string;
} | {
    ok: false;
    email: string;
    error: 'invalidEmail' | 'tryAgain';
} | {
    ok: false;
    email: string;
    error: 'locked';
    minutes: number;
};
export type VerifyCodeResult = {
    ok: false;
    email: string;
    error: 'invalidEmail' | 'invalidCode' | 'wrongCode' | 'notAllowed' | 'tryAgain';
} | {
    ok: false;
    email: string;
    error: 'locked';
    minutes: number;
};
export type SendCodeOptions = {
    /**
     * Who may get a code. `'all'`: every address, and a new user is made for a
     * new one. `'invited'`: only addresses that already have a user. A
     * function: the app's own list; an address it accepts gets a user.
     */
    newUsers: NewUsers;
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
     */
    allow?: (user: SignedIn) => boolean | Promise<boolean>;
};
/** Who a correct code signed in. */
export type SignedIn = {
    userId: string;
    email: string;
};
/**
 * Sends a one-time code. The answer is the same whether a code went out or
 * not, so the page does not tell who has an account: `{ ok: true }` for an
 * address that is unknown, not on the app's list, or rate limited. When
 * Supabase refuses to send, the server logs a warning with its error code.
 *
 * `tryAgain` is answered when Supabase cannot be reached, and, with
 * `newUsers: 'all'`, when the whole project has reached its email limit:
 * neither tells anything about the address.
 *
 * ```ts
 * export const requestCode = form(sendCode.schema, sendCode({ newUsers: 'invited' }));
 * ```
 */
export declare function sendCode(options: SendCodeOptions): (data: {
    email: string;
}) => Promise<SendCodeResult>;
export declare namespace sendCode {
    var schema: import("./schema.js").TextSchema<"email">;
}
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
export declare function verifyCode(options?: VerifyCodeOptions): (data: {
    email: string;
    code: string;
}) => Promise<VerifyCodeResult>;
export declare namespace verifyCode {
    var schema: import("./schema.js").TextSchema<"email" | "code">;
}
