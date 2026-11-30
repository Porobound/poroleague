<script lang="ts">
	import Medal from '#lib/components/Medal.svelte';
	import type { Rank } from '#lib/league/ranks.ts';

	// A medal that says what it is: its name and requirement show in a tooltip on hover, keyboard
	// focus or tap. A click, tap or Enter toggles it, Escape closes it. Without JavaScript it keeps a
	// native title.
	let {
		what,
		name,
		description,
		icon,
		rank,
		size = 36
	}: {
		what: string; // "Achievement", "Mastery"
		name: string;
		description: string;
		icon: string;
		rank: Rank;
		size?: number;
	} = $props();
	let el = $state<HTMLElement>();
	let hover = $state(false); // a mouse over it
	let open = $state(false); // keyboard focus, a click or a tap
	let js = $state(false);
	const label = $derived(`${what}: ${name}. ${description}`);
	$effect(() => {
		js = true;
	});

	// The tooltip lives on <body>, so a panel that clips can't cut it off.
	$effect(() => {
		if (!el || !(hover || open)) return;
		const at = el;
		const tip = document.createElement('div');
		tip.className = 'pb-flair-tip';
		tip.setAttribute('aria-hidden', 'true');
		const title = document.createElement('strong');
		title.textContent = name;
		const text = document.createElement('span');
		text.textContent = description;
		tip.append(title, text);
		document.body.append(tip);
		// Above the medal, or below when there's no room; never past the viewport's sides.
		const place = () => {
			const r = at.getBoundingClientRect();
			const right = document.documentElement.clientWidth;
			const x = Math.max(
				8,
				Math.min(right - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)
			);
			const above = r.top - 8 - tip.offsetHeight;
			tip.style.left = `${Math.round(x)}px`;
			tip.style.top = `${Math.round(above >= 8 ? above : r.bottom + 8)}px`;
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
			window.removeEventListener('scroll', place, true);
			window.removeEventListener('resize', place);
			window.removeEventListener('keydown', esc);
			tip.remove();
		};
	});
</script>

<button
	bind:this={el}
	type="button"
	aria-label={label}
	title={js ? undefined : label}
	onpointerenter={(e) => (hover = e.pointerType === 'mouse')}
	onpointerleave={() => (hover = false)}
	onfocus={() => (open = el?.matches(':focus-visible') ?? false)}
	onblur={() => (hover = open = false)}
	onclick={() => (open ? (hover = open = false) : (open = true))}
	><Medal {icon} {rank} {size} /></button
>

<style>
	button {
		display: inline-flex;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		line-height: 0;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
