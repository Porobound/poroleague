import { describe, expect, it } from 'vitest';
import { canEquip, choices, look, NOTHING, picks } from '#lib/league/cosmetics.ts';

const owned = new Set(['first-blood', 'dice-bronze', 'champion', 'renamed-bronze']);

describe('canEquip', () => {
	it('allows a title or badge only from owned, known achievements', () => {
		expect(canEquip('title', 'first-blood', owned)).toBe(true);
		expect(canEquip('badge', 'champion', owned)).toBe(true);
		expect(canEquip('title', 'dynasty', owned)).toBe(false); // not owned
		expect(canEquip('badge', 'renamed-bronze', owned)).toBe(false); // unknown id
	});

	it('always allows clearing a slot', () => {
		for (const slot of ['title', 'badge'] as const)
			expect(canEquip(slot, null, new Set())).toBe(true);
	});
});

describe('look', () => {
	it('draws nothing when nothing is equipped', () => {
		expect(look(NOTHING)).toEqual({ title: null, badge: null });
	});

	it('maps the columns to the title text and the badge with its rank', () => {
		expect(look({ titleAchievement: 'champion', badgeAchievement: 'dice-bronze' })).toEqual({
			title: 'Champion',
			badge: {
				name: 'Lucky',
				description: 'Win 3 dice rolls.',
				icon: '/achievements/glyphs/dice.svg',
				rank: 'bronze'
			}
		});
	});

	it('draws nothing for an id no longer in the list', () => {
		expect(look({ titleAchievement: 'gone', badgeAchievement: 'gone' })).toEqual({
			title: null,
			badge: null
		});
	});

	it('reads the columns back as form picks', () => {
		expect(picks({ ...NOTHING, badgeAchievement: 'first-blood' })).toEqual({
			title: null,
			badge: 'first-blood'
		});
	});
});

describe('choices', () => {
	it('offers only earned achievements, highest rank first', () => {
		const c = choices(owned);
		expect(c.titles.map((o) => o.id)).toEqual(['champion', 'dice-bronze', 'first-blood']);
		expect(c.badges.map((o) => o.label)).toEqual(['Champion', 'Lucky', 'First Blood']);
		expect(c.badges[2].badge).toMatchObject({
			icon: '/achievements/items/first-blood.png',
			rank: 'bronze'
		});
	});

	it('is empty for a player with nothing earned', () => {
		expect(choices(new Set())).toEqual({ titles: [], badges: [] });
	});
});
