import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// A minimal app that uses @mrhaugen/supabase-auth the way the README says,
// for the end-to-end tests. It runs against the local Supabase stack only.
export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			experimental: { remoteFunctions: true },
			compilerOptions: { experimental: { async: true } }
		})
	]
});
