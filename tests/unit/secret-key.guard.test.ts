import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// Requirement 6, the guard: the secret key lives in src/secret.ts and is used
// for the lock and for replacing a code, nothing else. Nothing the browser
// can import reaches it.

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const files = readdirSync(SRC, { recursive: true })
	.map(String)
	.filter((file) => file.endsWith('.ts'));
const read = (file: string) => readFileSync(join(SRC, file), 'utf8');

/** The local modules a file imports, followed all the way. */
function reaches(entry: string, seen = new Set<string>()): Set<string> {
	if (seen.has(entry)) return seen;
	seen.add(entry);
	for (const [, specifier] of read(entry).matchAll(/from\s+'(\.[^']+)'/g)) {
		reaches(resolve('/', dirname(entry), specifier!).slice(1).replace(/\.js$/, '.ts'), seen);
	}
	return seen;
}

describe('6. the secret key lives in one module', () => {
	// The Playwright helper is test code that runs in the test process, with a
	// key the test gives it. It is not part of what an app's server runs.
	const runtime = files.filter((file) => file !== 'testing.ts');

	test('only secret.ts makes a client with the secret key or uses the admin API', () => {
		expect(files).toContain('secret.ts');
		for (const file of runtime.filter((file) => file !== 'secret.ts')) {
			const code = read(file);
			expect(code, file).not.toMatch(/auth\.admin/);
			expect(code, file).not.toMatch(/generateLink|service_role/);
			// The key passes through two places on its way in: the option of
			// the hook and the one line that hands it to secret.ts.
			const mentions = code.match(/secretKey/g)?.length ?? 0;
			const allowed = file === 'handle.ts' ? 2 : file === 'types.ts' ? 1 : 0;
			expect(mentions, `${file} mentions the secret key`).toBeLessThanOrEqual(allowed);
		}
	});

	test('secret.ts does the lock and replaces a code, and nothing else', () => {
		const code = read('secret.ts');
		const rpcs = [...code.matchAll(/lock\(\s*'([^']+)'/g)].map(([, name]) => name);
		const admin = [...code.matchAll(/auth\.admin\.(\w+)/g)].map(([, name]) => name);

		expect(new Set(rpcs)).toEqual(
			new Set(['mrhaugen_auth_attempt', 'mrhaugen_auth_release', 'mrhaugen_auth_clear', 'mrhaugen_auth_locked_until'])
		);
		expect(new Set(admin)).toEqual(new Set(['generateLink']));
		// Every database call goes through `lock`, with one of the names above.
		expect(code.match(/\.rpc\(/g)).toHaveLength(1);
		expect(code).toMatch(/\.rpc\(name, \{ p_email: email \}\)/);
		expect(code).not.toMatch(/\.from\(|\.storage|\.functions|\.schema\(/);
	});

	test('nothing the browser can import reaches the secret key or server-only code', () => {
		for (const entry of ['layout.ts']) {
			const reached = [...reaches(entry)];
			expect(reached, entry).not.toContain('secret.ts');
			for (const file of reached) {
				expect(read(file), `${entry} → ${file}`).not.toMatch(/\$app\/server|secretKey/);
			}
		}
	});

	test('the server entry points do reach it, so the guard is looking at the right files', () => {
		expect([...reaches('index.ts')]).toContain('secret.ts');
	});
});
