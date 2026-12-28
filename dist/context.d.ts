import type { RequestEvent } from '@sveltejs/kit';
import type { SiteHint } from './cookies.js';
import type { SecretApi } from './secret.js';
import type { AllowNext, Auth } from './types.js';
export type RequestContext = {
    readonly url: string;
    readonly publishableKey: string;
    readonly browserClient: boolean;
    readonly siteHint: SiteHint | null;
    readonly loginPath: string;
    /** The app's rule for where a `next` may lead, or null without one. */
    readonly allowNext: AllowNext | null;
    readonly secret: SecretApi;
    /** What the verified token says, whether the session counts or not. */
    readonly auth: Auth | null;
    /** Whether the way the session was started is one the app accepts. */
    readonly accepted: boolean;
    /** True when Supabase could not say who this is: nobody is let in, nobody is signed out. */
    readonly unavailable: boolean;
    /** The status a remote call was refused with, so the hook can answer with it too. */
    refusedRemoteCall: false | 401 | 503;
};
export declare function setContext(event: RequestEvent, context: RequestContext): void;
export declare function getContext(event: RequestEvent): RequestContext;
