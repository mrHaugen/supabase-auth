<script lang="ts">
	let { data } = $props();

	// With a browser client: who the client in the browser says is signed in.
	let seenByBrowser = $state('');
	$effect(() => {
		data.supabase?.auth.getUser().then((answer) => (seenByBrowser = answer.data.user?.email ?? 'nobody'));
	});
</script>

<h1>Public page</h1>
<p data-testid="state">{data.user ? 'signed in' : 'signed out'}</p>
{#if data.supabase}
	<p data-testid="browser-client">{seenByBrowser}</p>
{/if}
