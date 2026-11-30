import { describe, expect, it } from 'vitest';
import { canEquip, choices, look, NOTHING, picks } from '#lib/league/cosmetics.ts';

const owned = new Set(['first-blood', 'dice-bronze', 'champion', 'renamed-bronze']);
const ranks = { Jinx: 'gold', Ahri: 'challenger', Vi: 'bronze' } as const;

describe('canEquip', () => {
	it('allows a title or badge only from owned, known achievements', () => {
		expect(canEquip('title', 'dice-bronze', owned)).toBe(true);
		expect(canEquip('badge', 'champion', owned)).toBe(true);
		expect(canEquip('title', 'dynasty', owned)).toBe(false); // not owned
		expect(canEquip('badge', 'renamed-bronze', owned)).toBe(false); // unknown id
	});

	it('refuses a title-less achievement as a title, not as a badge', () => {
		expect(canEquip('title', 'first-blood', owned)).toBe(false);
		expect(canEquip('badge', 'first-blood', owned)).toBe(true);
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

	it('shows the title, not the name, and nothing for a title-less achievement', () => {
		expect(look({ titleAchievement: 'revenge', badgeAchievement: null }).title).toBe(
			'the Revenger'
		);
		expect(look({ titleAchievement: 'first-blood', badgeAchievement: 'first-blood' })).toEqual({
			title: null,
			badge: expect.objectContaining({ name: 'First Blood' })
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
	it('offers only earned achievements, highest rank first; as titles only those that give one', () => {
		const c = choices(owned);
		expect(c.titles.map((o) => [o.id, o.label])).toEqual([
			['champion', 'Champion'],
			['dice-bronze', 'Lucky Roller']
		]);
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

describe('mastery', () => {
	it('equips a legend the player holds a rank in, not an unranked or unknown one', () => {
		expect(canEquip('title', 'mastery:jinx', new Set(), ranks)).toBe(true);
		expect(canEquip('badge', 'mastery:vi', new Set(), ranks)).toBe(true);
		expect(canEquip('badge', 'mastery:zed', new Set(), ranks)).toBe(false); // unranked
		expect(canEquip('title', 'mastery:nobody', new Set(), ranks)).toBe(false); // unknown
		expect(canEquip('title', 'mastery:jinx', owned)).toBe(false); // no ranks read
	});

	it('shows the legend at the current rank: "<Rank> <Legend>" and its portrait in the ring', () => {
		const e = { titleAchievement: 'mastery:jinx', badgeAchievement: 'mastery:ahri' };
		expect(look({ ...e, mastery: ranks })).toEqual({
			title: 'Gold Jinx',
			badge: {
				name: 'Ahri · Challenger',
				description: 'Challenger mastery: 100 or more matches as Ahri.',
				icon: '/achievements/champions/ahri.png',
				rank: 'challenger'
			}
		});
		expect(look({ ...e, mastery: { ...ranks, Jinx: 'platinum' } }).title).toBe('Platinum Jinx');
	});

	it('shows nothing once the rank is lost, and keeps the slot', () => {
		const e = { titleAchievement: 'mastery:jinx', badgeAchievement: 'mastery:jinx', mastery: {} };
		expect(look(e)).toEqual({ title: null, badge: null });
		expect(picks(e)).toEqual({ title: 'mastery:jinx', badge: 'mastery:jinx' });
		expect(look({ ...e, mastery: { Jinx: 'bronze' } }).title).toBe('Bronze Jinx');
	});

	it('keeps a worn legend without a rank in its slot, last, with no badge', () => {
		const c = choices(new Set(), ranks, { title: 'mastery:zed', badge: 'mastery:jinx' });
		expect(c.titles.at(-1)).toEqual({ id: 'mastery:zed', label: 'Zed · no rank now' });
		expect(c.badges.map((o) => o.id)).toEqual(['mastery:ahri', 'mastery:jinx', 'mastery:vi']);
	});

	it('offers one entry per ranked legend, after the achievements, highest rank first', () => {
		const c = choices(new Set(['first-blood']), ranks);
		expect(c.titles.map((o) => o.label)).toEqual(['Challenger Ahri', 'Gold Jinx', 'Bronze Vi']);
		expect(c.badges.map((o) => o.id)).toEqual([
			'first-blood',
			'mastery:ahri',
			'mastery:jinx',
			'mastery:vi'
		]);
		expect(c.badges[2]).toMatchObject({ label: 'Jinx · Gold', badge: { rank: 'gold' } });
	});
});
