<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { checkCode, requestCode } from './login.remote';

	// Both forms answer with what happened as a word; the texts are the app's.
	const sent = $derived(requestCode.result?.ok ? requestCode.result : null);
	const refused = $derived(checkCode.result ?? (requestCode.result?.ok === false ? requestCode.result : null));
	// The address travels from the first form to the second in a hidden field, never in the URL.
	const email = $derived(checkCode.result?.email ?? sent?.email ?? '');
	const step = $derived(checkCode.result || sent ? 'code' : 'email');
	// A remote form keeps its answer until the page is loaded again, so a
	// visitor who leaves and comes back would meet the second step, for the
	// address asked for before. This page starts over, in two ways. A visitor
	// who comes here by a link or a redirect in the app (anything but a page
	// load, which is `enter`) gets the page loaded anew:
	afterNavigate(({ type }) => {
		if (type !== 'enter' && (requestCode.result || checkCode.result)) location.reload();
	});
	// and so does one who follows this link from the second step.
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
