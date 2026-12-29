// What the server's log may say when a function of the app throws. The
// message of such an error is the app's and can hold anything: the address of
// a database, the address of a person. The log gets the name and the code of
// the error, when they are plain words, and nothing else.

const WORD = /^[a-z0-9_]{1,64}$/i;

const word = (value: unknown): string | null => {
	const text = typeof value === 'number' ? String(value) : value;
	return typeof text === 'string' && WORD.test(text) ? text : null;
};

/** The name and the code of what was thrown, as far as they are plain words; else `unknown`. */
function kindOf(thrown: unknown): string {
	let kind: (string | null)[] = [];
	try {
		const { name, code } = (typeof thrown === 'object' && thrown !== null ? thrown : {}) as Record<string, unknown>;
		kind = [word(name), word(code)];
	} catch {
		// an error that cannot be read is an unknown one
	}
	return kind.filter(Boolean).join(' ') || 'unknown';
}

/** Says that the app's function `name` threw, and what kind of error. Never its message. */
export function logThrown(name: 'newUsers' | 'allow' | 'allowNext', thrown: unknown): void {
	console.error(`[supabase-auth] ${name} failed: ${kindOf(thrown)}`);
}
