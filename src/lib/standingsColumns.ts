// The stat columns of the season standings, in the order a viewer chose. Kept in a cookie
// written in the browser and read by the page load, so the first HTML has the order.
export const COLUMNS = ['w', 'd', 'l', 'm', 'gw', 'pts'] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMNS_COOKIE = 'standings-cols';
export const COLUMN_LABEL: Record<Column, { abbr: string; name: string }> = {
	w: { abbr: 'W', name: 'Wins' },
	d: { abbr: 'D', name: 'Draws' },
	l: { abbr: 'L', name: 'Losses' },
	m: { abbr: 'M', name: 'Matches played' },
	gw: { abbr: 'GW%', name: 'Game-win %' },
	pts: { abbr: 'Pts', name: 'Points' }
};

// Anything but a permutation of the known columns gives the default order.
export function parseColumns(raw: string | undefined): Column[] {
	const cols = raw?.split('.') ?? [];
	const known = new Set<string>(COLUMNS);
	return cols.length === COLUMNS.length &&
		new Set(cols).size === cols.length &&
		cols.every((c) => known.has(c))
		? (cols as Column[])
		: [...COLUMNS];
}

export const columnsCookie = (order: Column[]) => order.join('.');

// Swaps the column with its neighbour; at either end nothing moves.
export function moveColumn(order: Column[], col: Column, by: -1 | 1): Column[] {
	const i = order.indexOf(col);
	const j = i + by;
	if (i < 0 || j < 0 || j >= order.length) return order;
	const next = [...order];
	[next[i], next[j]] = [next[j], next[i]];
	return next;
}
