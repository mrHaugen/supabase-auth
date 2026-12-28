import { requireUser } from '@mrhaugen/supabase-auth';
import { authedCommand, authedForm, authedQuery } from '#lib/server/authed.ts';

let saved = 0;

export const getSecret = authedQuery(() => ({
	secret: 'only for signed-in users',
	email: requireUser().email,
	saved
}));

export const save = authedCommand(() => {
	saved += 1;
	return { saved };
});

export const saveForm = authedForm(() => {
	saved += 1;
	return { saved };
});
