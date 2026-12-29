// Stands in for SvelteKit's `$app/env` in unit tests.
export let dev = false;
export let browser = false;
export const building = false;

export function setDev(value: boolean) {
	dev = value;
}

export function setBrowser(value: boolean) {
	browser = value;
}
