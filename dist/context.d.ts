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
    readonly auth: Auth | null;
    /** Set when a remote call was refused, so the hook can answer 401. */
    refusedRemoteCall: boolean;
};
export declare function setContext(event: RequestEvent, context: RequestContext): void;
export declare function getContext(event: RequestEvent): RequestContext;
