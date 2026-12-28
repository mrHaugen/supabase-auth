<script lang="ts">
	import { signOutForm } from './session.remote';

	let { data, children } = $props();
</script>

<header>
	<a href="/">Home</a>
	<a href="/app">App</a>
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
