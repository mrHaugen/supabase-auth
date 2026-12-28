import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, loginForms, newUser, stack, test } from './fixtures.ts';

const CLIENT = 'test-app/build/client';

test.describe('the built app', () => {
	test('[8] its server does not log the code, or who asked for one', async ({ request, baseURL, serverLog }) => {
		const email = await newUser('logged');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(email)).sent).toBe(true);
		expect((await forms.check(email, '123456')).error).toBe('wrongCode');

		const log = readFileSync(serverLog, 'utf8');
		// The server has started and written to this file.
		expect(log).toContain('Listening on');
		expect(log).not.toContain('one-time code');
		expect(log).not.toContain('[dev]');
		expect(log).not.toContain(email);
	});

	test('nothing the browser can load holds the secret key or the code that uses it', async ({ request }) => {
		const files = readdirSync(CLIENT, { recursive: true, encoding: 'utf8' }).filter((name) =>
			/\.(js|css|html|json|map)$/.test(name)
		);
		expect(files.length).toBeGreaterThan(5);
		const served = [
			...files.map((name) => [name, readFileSync(join(CLIENT, name), 'utf8')] as const),
			['/_app/env.js', await (await request.get('/_app/env.js')).text()] as const,
			['/login', await (await request.get('/login')).text()] as const
		];
		for (const [name, text] of served) {
			expect(text.includes(stack.secretKey), name).toBe(false);
			// The lock and the replacing of codes live in the one module that holds the secret key.
			expect(text.includes('mrhaugen_auth_'), name).toBe(false);
			expect(text.includes('secretKey'), name).toBe(false);
		}
	});
});
