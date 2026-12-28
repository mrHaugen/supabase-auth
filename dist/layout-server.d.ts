export type LayoutUser = {
    id: string;
    email: string | null;
};
export declare function load(): {
    user: LayoutUser | null;
};
