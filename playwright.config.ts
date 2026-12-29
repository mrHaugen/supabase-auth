import { defineConfig, devices } from '@playwright/test';
import { readStackEnv } from './scripts/stack-env.mjs';
import type { AppOptions } from './tests/e2e/fixtures.ts';

// The built test app runs three times from one build, against the local
// Supabase stack: once as most apps do (cookies hidden from scripts, only
// invited users), once with a client in the browser and the app's own access
// list, and once reaching Supabase through a proxy that outage.spec.ts tells
// to fail. Build first: pnpm build && pnpm --dir test-app build
const stack = readStackEnv();

// On the host of the stack, so the session cookies get the name they have there.
const proxy = { port: 4179, url: `http://${new URL(stack.API_URL).hostname}:4179` };
const OUTAGE = /outage\.spec\.ts$/;

const apps = [
	{ name: 'httponly', port: 4173, browserClient: false, newUsers: 'invited', supabaseUrl: stack.API_URL },
	{ name: 'browser-client', port: 4174, browserClient: true, newUsers: 'list', supabaseUrl: stack.API_URL },
	{ name: 'outage', port: 4178, browserClient: false, newUsers: 'invited', supabaseUrl: proxy.url }
] as const;

export default defineConfig<AppOptions>({
	testDir: 'tests/e2e',
	// Fails the run when a test leaves a user behind in the stack.
	globalSetup: './tests/e2e/leftover-users.ts',
	fullyParallel: false,
	workers: 1,
	forbidOnly: Boolean(process.env.CI),
	reporter: [['list']],
	use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
	projects: apps.map((app) => ({
		name: app.name,
		...(app.name === 'outage' ? { testMatch: OUTAGE } : { testIgnore: OUTAGE }),
		use: {
			baseURL: `http://localhost:${app.port}`,
			browserClient: app.browserClient,
			newUsers: app.newUsers,
			serverLog: `test-app/.logs/${app.name}.log`,
			supabaseUrl: app.supabaseUrl
		}
	})),
	webServer: [
		{
			command: 'node tests/e2e/outage-proxy.mjs',
			url: `${proxy.url}/__outage`,
			reuseExistingServer: false,
			env: { PORT: String(proxy.port), TARGET: stack.API_URL }
		},
		...apps.map((app) => ({
			// The server's output goes to a file, so a test can read what it logged.
			command: `mkdir -p .logs && exec node build > .logs/${app.name}.log 2>&1`,
			cwd: 'test-app',
			url: `http://localhost:${app.port}/`,
			reuseExistingServer: false,
			env: {
				PORT: String(app.port),
				ORIGIN: `http://localhost:${app.port}`,
				PUBLIC_SUPABASE_URL: app.supabaseUrl,
				PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.PUBLISHABLE_KEY,
				SUPABASE_SECRET_KEY: stack.SECRET_KEY,
				PUBLIC_BROWSER_CLIENT: String(app.browserClient),
				NEW_USERS: app.newUsers
			}
		}))
	]
});
