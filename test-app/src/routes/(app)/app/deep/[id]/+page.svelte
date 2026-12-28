<script lang="ts">
	import { page } from '$app/state';
</script>

<h1>Deep page {page.params.id}</h1>
<p data-testid="tab">{page.url.searchParams.get('tab')}</p>
