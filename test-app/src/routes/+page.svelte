<script lang="ts">
	import { invalidate } from '$app/navigation';

	let { data } = $props();

	// With a browser client: who the client in the browser says is signed in.
	let seenByBrowser = $state('');
	$effect(() => {
		data.supabase?.auth.getUser().then((answer) => (seenByBrowser = answer.data.user?.email ?? 'nobody'));
	});

	// The client in the browser refreshes the token itself, and writes the cookies again.
	let refreshed = $state('');
	async function refresh() {
		const answer = await data.supabase?.auth.refreshSession();
		refreshed = answer?.error ? 'failed' : 'refreshed';
	}
</script>

<h1>Public page</h1>
<p data-testid="state">{data.user ? 'signed in' : 'signed out'}</p>
<button onclick={() => invalidate('supabase:auth')}>Ask again</button>
{#if data.supabase}
	<p data-testid="browser-client">{seenByBrowser}</p>
	<button onclick={refresh}>Refresh in the browser</button>
	<button onclick={() => data.supabase?.auth.signOut({ scope: 'local' })}>Sign out in the browser</button>
	<p data-testid="refreshed">{refreshed}</p>
{/if}
