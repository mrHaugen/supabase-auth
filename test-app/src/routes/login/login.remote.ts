import { sendCode, verifyCode } from '@mrhaugen/supabase-auth';
import { form } from '$app/server';
import { newUsers } from '#lib/server/access.ts';

export const requestCode = form(sendCode.schema, sendCode({ newUsers }));
export const checkCode = form(verifyCode.schema, verifyCode({ afterLogin: '/app', newUsers }));
