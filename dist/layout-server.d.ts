export type LayoutUser = {
    id: string;
    email: string | null;
};
type ServerLoadEvent = {
    depends: (...dependencies: string[]) => void;
};
export declare function load(event: ServerLoadEvent): {
    user: LayoutUser | null;
};
export {};
