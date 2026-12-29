<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { signOutForm } from './session.remote';

	let { data, children } = $props();

	// With a client in the browser: it tells when the session changes there (a
	// sign-out, a sign-in in another tab). When it names another user than the
	// server did, the loads that depend on the session run again. What the
	// client says is a reason to ask the server, never the answer.
	onMount(() => {
		const listener = data.supabase?.auth.onAuthStateChange((_event, session) => {
			if ((session?.user.id ?? null) !== (data.user?.id ?? null)) void invalidate('supabase:auth');
		});
		return () => listener?.data.subscription.unsubscribe();
	});
</script>

<header>
	<a href="/">Home</a>
	<a href="/app">App</a>
	<a href="/private">Private</a>
	{#if data.user}
		<span data-testid="user">{data.user.email}</span>
		<form {...signOutForm}>
			<button>Sign out</button>
		</form>
	{:else}
		<a href="/login">Sign in</a>
	{/if}
</header>

<main>{@render children()}</main>
