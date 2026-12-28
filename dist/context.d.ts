import type { RequestEvent } from '@sveltejs/kit';
import type { SiteHint } from './cookies.js';
import type { SecretApi } from './secret.js';
import type { Auth } from './types.js';
export type RequestContext = {
    readonly url: string;
    readonly publishableKey: string;
    readonly browserClient: boolean;
    readonly siteHint: SiteHint | null;
    readonly loginPath: string;
    readonly secret: SecretApi;
    /** What the verified token says, whether the session counts or not. */
    readonly auth: Auth | null;
    /** Whether the way the session was started is one the app accepts. */
    readonly accepted: boolean;
    /** Set when a remote call was refused, so the hook can answer 401. */
    refusedRemoteCall: boolean;
};
export declare function setContext(event: RequestEvent, context: RequestContext): void;
export declare function getContext(event: RequestEvent): RequestContext;
