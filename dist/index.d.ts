export { supabaseAuth } from './handle.js';
export { protect, type ProtectOptions } from './protect.js';
export { authUnavailable, optionalUser, requireUser } from './user.js';
export { authed } from './authed.js';
export { sendCode, verifyCode, type SendCodeOptions, type SendCodeResult, type SignedIn, type VerifyCodeOptions, type VerifyCodeResult } from './login.js';
export { signOut, type SignOutOptions } from './sign-out.js';
export { safeNext, type SafeNextOptions } from './safe-next.js';
export { isSignedInHint } from './cookies.js';
export type { AllowNext, Auth, AuthLocals, GuardOptions, NewUsers, SupabaseAuthOptions } from './types.js';
