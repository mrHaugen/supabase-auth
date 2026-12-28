<script lang="ts">
	import { getSecret, save, saveForm } from './notes.remote';

	let { data } = $props();
	const note = $derived(await getSecret());
</script>

<h1>App</h1>
<p data-testid="email">{data.user?.email}</p>
<p data-testid="secret">{note.secret} ({note.email})</p>
<p data-testid="saved">{note.saved}</p>

<button
	onclick={async () => {
		await save();
		await getSecret().refresh();
	}}
>
	Save
</button>
<form {...saveForm}><button>Save with a form</button></form>
<a href="/app/deep/42?tab=notes">A deep page</a>
