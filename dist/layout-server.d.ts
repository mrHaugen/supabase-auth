import type { LayoutUser } from './layout.js';
export type { LayoutUser };
type ServerLoadEvent = {
    depends: (...dependencies: string[]) => void;
};
export declare function load(event: ServerLoadEvent): {
    user: LayoutUser | null;
};
