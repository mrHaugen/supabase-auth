import { defineConfig, devices } from '@playwright/test';
import { readStackEnv } from './scripts/stack-env.mjs';
import type { AppOptions } from './tests/e2e/fixtures.ts';

// The built test app runs twice from one build, against the local Supabase
// stack: once as most apps do (cookies hidden from scripts, only invited
// users) and once with a client in the browser and the app's own access list.
// Build first: pnpm build && pnpm --dir test-app build
const stack = readStackEnv();

const apps = [
	{ name: 'httponly', port: 4173, browserClient: false, newUsers: 'invited' },
	{ name: 'browser-client', port: 4174, browserClient: true, newUsers: 'list' }
] as const;

export default defineConfig<AppOptions>({
	testDir: 'tests/e2e',
	fullyParallel: false,
	workers: 1,
	forbidOnly: Boolean(process.env.CI),
	reporter: [['list']],
	use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
	projects: apps.map((app) => ({
		name: app.name,
		use: {
			baseURL: `http://localhost:${app.port}`,
			browserClient: app.browserClient,
			newUsers: app.newUsers,
			serverLog: `test-app/.logs/${app.name}.log`
		}
	})),
	webServer: apps.map((app) => ({
		// The server's output goes to a file, so a test can read what it logged.
		command: `mkdir -p .logs && exec node build > .logs/${app.name}.log 2>&1`,
		cwd: 'test-app',
		url: `http://localhost:${app.port}/`,
		reuseExistingServer: false,
		env: {
			PORT: String(app.port),
			ORIGIN: `http://localhost:${app.port}`,
			PUBLIC_SUPABASE_URL: stack.API_URL,
			PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.PUBLISHABLE_KEY,
			SUPABASE_SECRET_KEY: stack.SECRET_KEY,
			PUBLIC_BROWSER_CLIENT: String(app.browserClient),
			NEW_USERS: app.newUsers
		}
	}))
});
