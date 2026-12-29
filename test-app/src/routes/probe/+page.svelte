<script lang="ts">
	// A public page that calls remote functions meant for signed-in users, as
	// anyone on the internet can: the tests watch what the server answers.
	import { getSecret, save } from '../(app)/app/notes.remote';
	import { cannotSay, whoAmI } from '../session.remote';

	let answer = $state('');

	async function call(fn: () => PromiseLike<unknown>) {
		try {
			answer = JSON.stringify(await fn());
		} catch (error) {
			answer = `error ${(error as { status?: number }).status}`;
		}
	}
</script>

<h1>Probe</h1>
<button onclick={() => call(() => getSecret())}>Query</button>
<button onclick={() => call(() => save())}>Command</button>
<button onclick={() => call(() => whoAmI())}>Who am I</button>
<button onclick={() => call(() => cannotSay())}>Unavailable</button>
<p data-testid="answer">{answer}</p>
