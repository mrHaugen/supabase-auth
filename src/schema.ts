// The two login forms take short text fields. A schema of our own, in the
// Standard Schema shape SvelteKit's `form` reads, so the package needs no
// validation library. What an address or a code must look like is checked in
// the handlers, which answer with an error the page can show.

type Issue = { message: string; path?: PropertyKey[] };
type Result<Output> = { value: Output; issues?: undefined } | { issues: Issue[] };

/** A Standard Schema (https://standardschema.dev), version 1. */
export type TextSchema<Fields extends string> = {
	readonly '~standard': {
		readonly version: 1;
		readonly vendor: string;
		readonly validate: (value: unknown) => Result<Record<Fields, string>>;
		readonly types?: { readonly input: Record<Fields, string>; readonly output: Record<Fields, string> };
	};
};

const LONGEST = 320;

/** An object with these fields, each a string of reasonable length. Other fields are dropped. */
export function textFields<Fields extends string>(...fields: Fields[]): TextSchema<Fields> {
	return {
		'~standard': {
			version: 1,
			vendor: 'mrhaugen-supabase-auth',
			validate(value) {
				const input = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
				const output = {} as Record<Fields, string>;
				const issues: Issue[] = [];
				for (const field of fields) {
					const text = input[field];
					if (typeof text === 'string' && text.length <= LONGEST) output[field] = text;
					else issues.push({ message: 'invalid', path: [field] });
				}
				return issues.length ? { issues } : { value: output };
			}
		}
	};
}
