<script lang="ts">
	import { page } from '$app/state';
	import { checkCode, requestCode } from './login.remote';

	// Both forms answer with what happened as a word; the texts are the app's.
	const sent = $derived(requestCode.result?.ok ? requestCode.result : null);
	const refused = $derived(checkCode.result ?? (requestCode.result?.ok === false ? requestCode.result : null));
	// The address travels from the first form to the second in a hidden field, never in the URL.
	const email = $derived(checkCode.result?.email ?? sent?.email ?? '');
	const step = $derived(checkCode.result || sent ? 'code' : 'email');
	// A remote form keeps its answer while the page's JavaScript lives, so a
	// visitor who leaves and comes back still meets the second step. This
	// link loads the page anew, which starts over.
	const next = $derived(page.url.searchParams.get('next'));
	const startOver = $derived(next === null ? '/login' : `/login?next=${encodeURIComponent(next)}`);
</script>

<h1>Sign in</h1>

{#if refused}
	<p role="alert" data-testid="error">
		{refused.error}{refused.error === 'locked' ? ` ${refused.minutes}` : ''}
	</p>
{/if}

{#if step === 'email'}
	<form {...requestCode}>
		<label>Email <input {...requestCode.fields.email.as('email')} required /></label>
		<button>Send code</button>
	</form>
{:else}
	<p data-testid="sent">Code sent to {email}</p>
	<form {...checkCode}>
		<input {...checkCode.fields.email.as('hidden', email)} />
		<label>
			Code
			<input {...checkCode.fields.code.as('text')} inputmode="numeric" autocomplete="one-time-code" required />
		</label>
		<button>Sign in</button>
	</form>
	<a href={startOver} data-sveltekit-reload>Use another address</a>
{/if}
