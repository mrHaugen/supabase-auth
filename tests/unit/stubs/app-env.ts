// Stands in for SvelteKit's `$app/env` in unit tests.
export let dev = false;
export const browser = false;
export const building = false;

export function setDev(value: boolean) {
	dev = value;
}
