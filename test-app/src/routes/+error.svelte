<script lang="ts">
	import { page } from '$app/state';
</script>

<!-- What a load or a remote function threw, `requireUser()` included: the app's own text for the 503. -->
{#if page.status === 503}
	<h1 data-testid="outage">We cannot check who you are right now. Try again in a moment.</h1>
{:else}
	<h1>{page.status} {page.error?.message}</h1>
{/if}
