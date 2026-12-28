import type { AuthLocals } from '@mrhaugen/supabase-auth';

declare global {
	namespace App {
		// eslint-disable-next-line @typescript-eslint/no-empty-object-type
		interface Locals extends AuthLocals {}
	}
}

export {};
