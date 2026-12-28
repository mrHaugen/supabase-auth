<script lang="ts">
	import type { SupabaseClient } from '@supabase/supabase-js';

	let { data } = $props();

	// A type test, checked by `pnpm check`: with the load of `browserClient`
	// exported directly, pages know what `data.user` and `data.supabase` are.
	type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
	const userIsTyped: Same<typeof data.user, { id: string; email: string | null } | null> = true;
	const clientIsTyped: Same<typeof data.supabase, SupabaseClient | null> = true;
</script>

<h1>Typed</h1>
<p data-testid="typed-user">{data.user?.email ?? 'nobody'}</p>
<p data-testid="typed">{userIsTyped && clientIsTyped}</p>
