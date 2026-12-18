<script lang="ts">
	let { ping }: { ping: { message: string; url: string } } = $props();
	const id = $props.id();
</script>

<!-- A real link, so the channel still opens when the clipboard is refused or JavaScript is off. -->
<span class="ping">
	<a
		class="pb-btn pb-btn-secondary pb-btn-sm"
		href={ping.url}
		target="_blank"
		rel="noopener"
		aria-describedby={id}
		onclick={() => navigator.clipboard?.writeText(ping.message).catch(() => {})}>Ping in Discord</a
	>
	<span class="pb-hint pb-muted" {id}>Copies a message, paste it in the channel</span>
</span>
