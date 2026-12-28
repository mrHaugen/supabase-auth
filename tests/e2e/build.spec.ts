import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, loginForms, newAddress, newUser, stack, test } from './fixtures.ts';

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

	test('[8] its server says when Supabase sent no code, with the error code and without the address', async ({
		request,
		baseURL,
		serverLog,
		newUsers
	}) => {
		const warnings = (code: string) =>
			readFileSync(serverLog, 'utf8').split(`[supabase-auth] no code was sent: ${code} `).length - 1;
		const limited = warnings('over_email_send_rate_limit');
		const email = await newUser('unsent');
		const forms = await loginForms(request, baseURL!);
		expect((await forms.send(email)).sent).toBe(true);
		expect(warnings('over_email_send_rate_limit')).toBe(limited);

		// Asked again at once: Supabase sends one code per address in 20 seconds
		// (config.toml). The page says the same; the server's log says why.
		expect((await forms.send(email)).sent).toBe(true);
		await expect.poll(() => warnings('over_email_send_rate_limit')).toBe(limited + 1);
		const log = readFileSync(serverLog, 'utf8');
		expect(log).toContain('[supabase-auth] no code was sent: over_email_send_rate_limit (429)');
		expect(log).not.toContain(email);

		if (newUsers === 'invited') {
			// An address without a user gets no code, which is as it should be: no warning.
			expect((await forms.send(newAddress('stranger'))).sent).toBe(true);
			expect(warnings('otp_disabled')).toBe(0);
		}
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
