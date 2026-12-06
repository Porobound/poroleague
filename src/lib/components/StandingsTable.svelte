<script lang="ts">
	import PlayerName from '#lib/components/PlayerName.svelte';
	import { pct } from '#lib/format.ts';
	import type { GroupStanding } from '#lib/server/seasons.ts';
	import { COLUMN_LABEL, type Column } from '#lib/standingsColumns.ts';

	let {
		rows,
		cut,
		slug,
		me = null,
		showTies = false,
		columns
	}: {
		rows: GroupStanding['rows'];
		cut: number;
		slug: string;
		me?: string | null;
		showTies?: boolean;
		columns: Column[];
	} = $props();
	// Phones hide these wherever the viewer put them.
	const opt = (c: Column) => c === 'w' || c === 'd' || c === 'l';
	// The cut line's label sits in the last column that phones still show.
	const cutCol = $derived(columns.findLast((c) => !opt(c)));
	type Row = GroupStanding['rows'][number];
	const value = (r: Row, c: Column) =>
		({
			w: r.wins,
			d: r.draws,
			l: r.losses,
			m: r.played,
			gw: r.played ? pct(r.gwp) : '—',
			pts: r.points
		})[c];
	const muted = (r: Row, c: Column) => opt(c) && !value(r, c);
	// Nobody has played: rows are still in name order, so show no ranks or cut line yet.
	const fresh = $derived(rows.every((r) => !r.played));
	// Erased players can't advance, so the cut counts only the rows that can, as when it is drawn.
	const eligible = $derived(rows.flatMap((r, i) => (r.former ? [] : [i])));
	// Index of the last row inside the cut; -1 until there are results and the cut leaves someone out.
	const line = $derived(!fresh && cut > 0 && cut < eligible.length ? eligible[cut - 1] : -1);
</script>

<table class="pb-table">
	<thead>
		<tr>
			<th class="pb-num">#</th>
			<th>Player</th>
			{#each columns as c (c)}
				<th class={['pb-num', opt(c) && 'pb-opt']}
					><abbr title={COLUMN_LABEL[c].name}>{COLUMN_LABEL[c].abbr}</abbr></th
				>
			{/each}
		</tr>
	</thead>
	<tbody>
		{#each rows as r, i (r.playerId)}
			<tr
				class={[
					r.playerId === me && 'is-me',
					i <= line && !r.former && 'is-in',
					i === line && 'is-cut'
				]}
			>
				<td class={['pb-rank', i === 0 && r.played > 0 && 'is-podium']}
					><span class="pb-rank-chip">{fresh ? '–' : i + 1}</span></td
				>
				<td class="pb-player-cell">
					<PlayerName
						cell
						name={r.name}
						avatar={r.avatar}
						former={r.former}
						title={r.title}
						badge={r.badge}
						href="/seasons/{slug}/players/{r.playerId}"
					>
						{#if showTies && r.unresolvedTie}<span class="pb-tie" title="Tied: an organizer decides"
								>Tie</span
							>{/if}
					</PlayerName>
				</td>
				{#each columns as c (c)}
					<td
						class={[
							'pb-num',
							opt(c) && 'pb-opt',
							c === 'pts' && 'pb-pts',
							muted(r, c) && 'pb-muted'
						]}
						data-cut={i === line && c === cutCol ? `Top ${cut} advance` : undefined}
						>{value(r, c)}</td
					>
				{/each}
			</tr>
		{/each}
	</tbody>
</table>
