// How long a request waits for a token to be refreshed.
//
// auth-js goes on trying a refresh that fails on the network or with a 5xx
// for about half a minute. That suits a tab in a browser, not a request that
// someone waits for. A request tries for about a second, which rides out a
// short failure, and then tells auth-js to stop, with an answer it does not
// try again. The hook reads that answer as it reads any rate limit: Supabase
// could not say who this is.
/** How long a request goes on trying, in milliseconds. */
const PATIENCE = 1000;
/** How long one try may take. */
const ONE_TRY = 2000;
const isRefresh = (input) => String(input instanceof Request ? input.url : input).includes('/token?grant_type=refresh_token');
const gaveUp = () => Response.json({ error_code: 'refresh_abandoned', msg: 'Supabase did not refresh the token in time' }, { status: 429 });
/** `fetch` for the Supabase client of one request. */
export function patientFetch() {
    let deadline;
    return async (input, init) => {
        if (!isRefresh(input))
            return fetch(input, init);
        deadline ??= Date.now() + PATIENCE;
        const signals = [AbortSignal.timeout(ONE_TRY), ...(init?.signal ? [init.signal] : [])];
        let response;
        try {
            response = await fetch(input, { ...init, signal: AbortSignal.any(signals) });
        }
        catch (error) {
            if (Date.now() >= deadline)
                return gaveUp();
            throw error; // auth-js tries again shortly
        }
        return response.status >= 500 && Date.now() >= deadline ? gaveUp() : response;
    };
}
