import { describe, expect, it } from 'vitest';
import { COLUMNS, columnsCookie, moveColumn, parseColumns } from './standingsColumns.ts';

describe('parseColumns', () => {
	it('gives the default order without a cookie', () => {
		expect(parseColumns(undefined)).toEqual(['w', 'd', 'l', 'm', 'gw', 'pts']);
		expect(parseColumns('')).toEqual([...COLUMNS]);
	});

	it('reads a permutation of the known columns', () => {
		expect(parseColumns('m.w.d.l.gw.pts')).toEqual(['m', 'w', 'd', 'l', 'gw', 'pts']);
	});

	it.each([
		['a column missing', 'm.w.d.l.gw'],
		['a column twice', 'm.m.w.d.l.gw'],
		['an unknown column', 'm.w.d.l.gw.xp'],
		['an extra column', 'm.w.d.l.gw.pts.pts'],
		['another separator', 'm,w,d,l,gw,pts'],
		['upper case', 'M.W.D.L.GW.PTS'],
		['junk', '<script>']
	])('ignores %s', (_, raw) => {
		expect(parseColumns(raw)).toEqual([...COLUMNS]);
	});

	it('reads back what it writes', () => {
		const order = moveColumn([...COLUMNS], 'pts', -1);
		expect(parseColumns(columnsCookie(order))).toEqual(order);
	});
});

describe('moveColumn', () => {
	it('moves a column one place left or right', () => {
		expect(moveColumn([...COLUMNS], 'm', -1)).toEqual(['w', 'd', 'm', 'l', 'gw', 'pts']);
		expect(moveColumn([...COLUMNS], 'w', 1)).toEqual(['d', 'w', 'l', 'm', 'gw', 'pts']);
	});

	it('leaves the order alone at either end', () => {
		const order = [...COLUMNS];
		expect(moveColumn(order, 'w', -1)).toBe(order);
		expect(moveColumn(order, 'pts', 1)).toBe(order);
	});

	it('does not change the order it was given', () => {
		const order = [...COLUMNS];
		moveColumn(order, 'd', 1);
		expect(order).toEqual([...COLUMNS]);
	});
});
