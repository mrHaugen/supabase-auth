type Issue = {
    message: string;
    path?: PropertyKey[];
};
type Result<Output> = {
    value: Output;
    issues?: undefined;
} | {
    issues: Issue[];
};
/** A Standard Schema (https://standardschema.dev), version 1. */
export type TextSchema<Fields extends string> = {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        readonly validate: (value: unknown) => Result<Record<Fields, string>>;
        readonly types?: {
            readonly input: Record<Fields, string>;
            readonly output: Record<Fields, string>;
        };
    };
};
/** An object with these fields, each a string of reasonable length. Other fields are dropped. */
export declare function textFields<Fields extends string>(...fields: Fields[]): TextSchema<Fields>;
export {};
