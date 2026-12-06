<script lang="ts" module>
	import type { Badge } from '#lib/league/cosmetics.ts';

	// One choice: `badge` draws the achievement's medal.
	export type Choice = { value: string; label: string; badge?: Badge };
</script>

<script lang="ts">
	import Medal from '#lib/components/Medal.svelte';

	// One choice out of a few or of dozens. The form field is always a native select; with
	// JavaScript the design system's picker stands in for it, showing icons and a filter.
	let {
		label,
		name,
		value = $bindable(''),
		options
	}: {
		label: string;
		name: string;
		value?: string;
		options: Choice[];
	} = $props();
	const NONE: Choice = { value: '', label: 'None' };
	const FILTER_FROM = 8;
	let js = $state(false);
	let open = $state(false);
	let q = $state('');
	let btn = $state<HTMLButtonElement>();
	$effect(() => {
		js = true;
	});
	const needle = $derived(q.trim().toLowerCase());
	const shown = $derived(options.filter((o) => o.label.toLowerCase().includes(needle)));
	const current = $derived(options.find((o) => o.value === value) ?? NONE);
	// Closing hands focus back to the picker's button, so the keyboard user stays in place.
	const close = () => {
		open = false;
		q = '';
		btn?.focus();
	};
	const pick = (v: string) => {
		value = v;
		close();
	};
</script>

{#snippet icon(o: Choice)}
	{#if o.badge}
		<Medal icon={o.badge.icon} rank={o.badge.rank} size={26} />
	{:else}
		<span class="pb-picker-none" aria-hidden="true"></span>
	{/if}
{/snippet}

{#snippet option(o: Choice)}
	<li role="presentation">
		<button
			type="button"
			role="option"
			aria-selected={o.value === value}
			class={['pb-picker-opt', o.value === value && 'is-on']}
			onclick={() => pick(o.value)}
		>
			{@render icon(o)}<span class="pb-picker-lbl">{o.label}</span>
			{#if o.value === value}
				<svg
					class="pb-picker-check"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg
				>
			{/if}
		</button>
	</li>
{/snippet}

{#if js}
	<div
		class={['pb-picker', open && 'is-open']}
		role="presentation"
		onkeydown={(e) => e.key === 'Escape' && open && close()}
	>
		<span class="pb-picker-k" id="pk-{name}-l">{label}</span>
		<button
			bind:this={btn}
			type="button"
			class="pb-picker-btn"
			aria-haspopup="listbox"
			aria-expanded={open}
			aria-labelledby="pk-{name}-l pk-{name}-v"
			onclick={() => (open = !open)}
		>
			{@render icon(current)}<span id="pk-{name}-v" class="pb-picker-lbl">{current.label}</span>
			<svg
				class="pb-picker-chev"
				width="16"
				height="16"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg
			>
		</button>
		{#if open}
			<div class="pb-picker-panel">
				{#if options.length > FILTER_FROM}
					<input
						type="search"
						class="pb-input pb-picker-q"
						placeholder="Filter"
						aria-label="Filter {label.toLowerCase()}"
						bind:value={q}
					/>
				{/if}
				<div class="pb-picker-list" role="listbox" aria-labelledby="pk-{name}-l">
					<ul>
						{#if !needle}{@render option(NONE)}{/if}
						{#each shown as o (o.value)}{@render option(o)}{/each}
					</ul>
					{#if needle && !shown.length}<p class="pb-picker-empty">No matches</p>{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}
<label class="pb-field" hidden={js}>
	{label}
	<select class="pb-input pb-select" {name} bind:value>
		<option value="">None</option>
		{#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
	</select>
</label>
