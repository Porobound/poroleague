<script lang="ts">
	import Medal from '#lib/components/Medal.svelte';
	import type { Badge } from '#lib/league/cosmetics.ts';
	import { RANK_NAME } from '#lib/league/ranks.ts';

	// The equipped badge: the achievement's medal, its icon in a ring of its rank. Its name and
	// requirement show in a tooltip on hover, keyboard focus or tap; a click, tap or Enter toggles
	// it, Escape or a tap elsewhere closes it. `inert` is for a chip inside a link (bracket slots,
	// match rows): no button there, so hover only.
	let { badge, inert = false }: { badge: Badge; inert?: boolean } = $props();
	let el = $state<HTMLElement>();
	let hover = $state(false); // a mouse over it
	let open = $state(false); // keyboard focus, a click or a tap
	let js = $state(false);
	const label = $derived(
		`Badge: ${badge.name}. ${badge.description} ${RANK_NAME[badge.rank]} rank.`
	);
	$effect(() => {
		js = true;
	});

	// The tooltip lives on <body>, so tables that scroll and panels that clip can't cut it off.
	$effect(() => {
		if (!el || !(hover || open)) return;
		const at = el;
		const tip = document.createElement('div');
		tip.className = 'pb-flair-tip';
		tip.setAttribute('aria-hidden', 'true');
		const name = document.createElement('strong');
		name.textContent = badge.name;
		const text = document.createElement('span');
		text.textContent = badge.description;
		tip.append(name, text);
		document.body.append(tip);
		// Below the chip, or above when there's no room; never past the viewport's sides.
		const place = () => {
			const r = at.getBoundingClientRect();
			const right = document.documentElement.clientWidth;
			const x = Math.max(
				8,
				Math.min(right - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)
			);
			const below = r.bottom + 8;
			const above = r.top - 8 - tip.offsetHeight;
			const y = below + tip.offsetHeight > window.innerHeight - 8 && above >= 8 ? above : below;
			tip.style.left = `${Math.round(x)}px`;
			tip.style.top = `${Math.round(y)}px`;
		};
		place();
		const close = () => (hover = open = false);
		const esc = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && !e.defaultPrevented) close();
		};
		// Safari doesn't focus a button on click or tap, so blur alone can't close a pinned tip.
		const away = (e: PointerEvent) => {
			if (!at.contains(e.target as Node)) close();
		};
		window.addEventListener('scroll', place, true);
		window.addEventListener('resize', place);
		window.addEventListener('keydown', esc);
		document.addEventListener('pointerdown', away);
		return () => {
			document.removeEventListener('pointerdown', away);
			window.removeEventListener('keydown', esc);
			window.removeEventListener('scroll', place, true);
			window.removeEventListener('resize', place);
			tip.remove();
		};
	});
</script>

<!-- Without JavaScript the native title is the tooltip; with it, ours replaces it. -->
{#if inert}
	<span
		bind:this={el}
		class="pb-flair"
		role="img"
		aria-label={label}
		title={js ? undefined : label}
		onmouseenter={() => (hover = true)}
		onmouseleave={() => (hover = false)}
		><Medal icon={badge.icon} rank={badge.rank} size={20} /></span
	>
{:else}
	<button
		bind:this={el}
		type="button"
		class="pb-flair"
		aria-label={label}
		title={js ? undefined : label}
		onpointerenter={(e) => (hover = e.pointerType === 'mouse')}
		onpointerleave={() => (hover = false)}
		onfocus={() => (open = el?.matches(':focus-visible') ?? false)}
		onblur={() => (hover = open = false)}
		onclick={() => (open ? (hover = open = false) : (open = true))}
		><Medal icon={badge.icon} rank={badge.rank} size={20} /></button
	>
{/if}
