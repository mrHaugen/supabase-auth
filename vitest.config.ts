import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = (name: string) => fileURLToPath(new URL(`./tests/unit/stubs/${name}`, import.meta.url));

export default defineConfig({
	resolve: {
		alias: {
			'$app/server': stub('app-server.ts'),
			'$app/env': stub('app-env.ts')
		}
	},
	test: {
		environment: 'node',
		include: ['tests/unit/**/*.test.ts'],
		expect: { requireAssertions: true },
		restoreMocks: true,
		unstubGlobals: true
	}
});
