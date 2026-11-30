import { describe, expect, it } from 'vitest';
import { cardContext, matchCard, titlesOf, withBadges, type CardMatch } from '#lib/matchCard.ts';

const people = ['p1', 'p2', 'p3'].map((id, i) => ({
	playerId: id,
	displayName: `Player ${i + 1}`,
	avatar: null,
	dropped: id === 'p3',
	former: false
}));
const season: Parameters<typeof cardContext>[0] = {
	slug: 's1',
	status: 'play',
	deadline: null,
	startDate: '2026-10-05',
	roundsPerWeek: 2,
	publishedRound: 99
};
// Week 3 of the season: rounds 1–4 are from earlier weeks.
const NOW = new Date('2026-10-20T12:00:00Z');
const ctx = (viewerId: string | null = null, s = season) => cardContext(s, people, viewerId, NOW);

const match = (m: Partial<CardMatch> = {}): CardMatch => ({
	id: 7,
	group: 1,
	round: 5,
	p1Id: 'p1',
	p2Id: 'p2',
	p1Games: null,
	p2Games: null,
	p1Legend: null,
	p2Legend: null,
	diceWinnerId: null,
	reportedBy: null,
	flaggedBy: null,
	flagResolvedAt: null,
	...m
});
const reported = {
	p1Games: 2,
	p2Games: 1,
	p1Legend: 'Jinx',
	p2Legend: 'Viktor',
	diceWinnerId: 'p2',
	reportedBy: 'p1'
};

describe('matchCard status', () => {
	it('ranks void over flagged over reported over overdue over scheduled', () => {
		const status = (m: Partial<CardMatch>) => matchCard(match(m), ctx()).status;
		expect(status({ p2Id: 'p3', ...reported, flaggedBy: 'p2' })).toBe('void');
		expect(status({ ...reported, round: 1, flaggedBy: 'p2' })).toBe('flagged');
		expect(status({ ...reported, flaggedBy: 'p2', flagResolvedAt: NOW })).toBe('reported');
		expect(status({ ...reported, round: 1 })).toBe('reported');
		expect(status({ round: 4 })).toBe('overdue');
		expect(status({ round: 5 })).toBe('scheduled');
	});

	it('marks a resolved flag', () => {
		const resolved = (m: Partial<CardMatch>) => matchCard(match(m), ctx()).props.resolved;
		expect(resolved({ ...reported, flaggedBy: 'p2', flagResolvedAt: NOW })).toBe(true);
		expect(resolved({ ...reported, flaggedBy: 'p2' })).toBe(false);
		expect(resolved(reported)).toBe(false);
	});

	it('is never overdue outside play or after the deadline', () => {
		const status = (s: typeof season) => matchCard(match({ round: 1 }), ctx(null, s)).status;
		expect(status({ ...season, status: 'finished' })).toBe('scheduled');
		expect(status({ ...season, deadline: '2026-10-01' })).toBe('scheduled');
	});
});

describe('matchCard props', () => {
	it('builds the card for a reported match', () => {
		const card = matchCard(match(reported), ctx('p2'));
		expect(card.mine).toBe(true);
		expect(card).toMatchObject({
			ids: ['p1', 'p2'],
			you: 1,
			round: 5,
			week: 3,
			early: false,
			walkover: null
		});
		expect(card.props).toMatchObject({
			head: 'Group A · Round 5',
			dice: 1,
			note: 'Reported by Player 1',
			link: { href: '/seasons/s1/matches/7', label: 'View' },
			sides: [
				{ name: 'Player 1', legend: 'Jinx', games: 2, href: '/seasons/s1/players/p1' },
				{ name: 'Player 2', legend: 'Viktor', games: 1 }
			]
		});
	});

	it('offers Report to a player in the match only', () => {
		expect(matchCard(match(), ctx('p1')).props.link.label).toBe('Report');
		const other = matchCard(match(), ctx('p3'));
		expect([other.mine, other.props.link.label]).toEqual([false, 'View']);
		expect(matchCard(match(), ctx()).props.link.label).toBe('View');
	});

	it('marks a former player and drops their link', () => {
		const c = cardContext(
			season,
			[...people.slice(1), { ...people[0], displayName: 'Former player 1', former: true }],
			null,
			NOW
		);
		const [p1, p2] = matchCard(match(), c).props.sides;
		expect(p1).toMatchObject({ name: 'Former player 1', former: true, href: null });
		expect(p2).toMatchObject({ former: false, href: '/seasons/s1/players/p2' });
	});

	it('handles playoffs, unknown people and void notes', () => {
		const card = matchCard(
			match({ group: null, p2Id: 'gone', reportedBy: 'org', diceWinnerId: 'x' }),
			ctx()
		);
		expect(card.props).toMatchObject({
			head: 'Round 5',
			dice: null,
			note: 'Reported by an organizer'
		});
		expect(card.props.sides[1]).toMatchObject({ name: 'Unknown', avatar: null });
		expect(matchCard(match({ p2Id: 'p3' }), ctx()).props.note).toBe('Void: a player dropped');
	});
});

describe('playoff cards', () => {
	it('labels playoff matches and keeps them open after the league deadline', () => {
		const season = {
			slug: 's',
			status: 'topcut',
			deadline: '2026-01-01',
			startDate: '2025-12-01',
			roundsPerWeek: 2,
			publishedRound: 0
		};
		const people = ['p1', 'p2'].map((id) => ({
			playerId: id,
			displayName: id,
			avatar: null,
			dropped: false,
			former: false
		}));
		const base = {
			id: 1,
			group: null,
			round: 2,
			slot: 1,
			stage: 'playoff' as const,
			p1Id: 'p1',
			p2Id: 'p2',
			p1Games: null,
			p2Games: null,
			p1Legend: null,
			p2Legend: null,
			diceWinnerId: null,
			reportedBy: null,
			flaggedBy: null,
			flagResolvedAt: null,
			walkoverId: null
		};
		const ctx = cardContext(season, people, 'p1', new Date('2026-06-01'), 3);
		const card = matchCard(base, ctx);
		expect(card.props.head).toBe('Semifinal 2');
		expect(card.status).toBe('scheduled');
		expect(card.props.link.label).toBe('Report');
		const wo = matchCard({ ...base, walkoverId: 'p2' }, ctx);
		expect(wo.props.note).toBe('Walkover · p2 advances');
		expect([card.round, card.you, card.early]).toEqual(['SF 2', 0, false]);
		expect(wo.walkover).toBe('p2');
		expect(wo.props.link.label).toBe('View');
	});
});

describe('early matches (holiday mode)', () => {
	it('notes an early match until its week is published', () => {
		const s = { ...season, publishedRound: 1, roundsPerWeek: 2 };
		const note = (m: Partial<CardMatch>) => matchCard(match(m), ctx('p1', s)).props.note;
		expect(note({ round: 3 })).toBe('Unlocked early');
		expect(note({ round: 3, ...reported })).toBe(
			'Played early, hidden from everyone else until week 2 is published'
		);
		expect(note({ round: 1, ...reported })).toMatch(/^Reported by/);
		const card = (round: number) => matchCard(match({ round }), ctx('p1', s));
		expect([card(3).early, card(3).week, card(1).early]).toEqual([true, 2, false]);
	});
});

describe('On holiday tag', () => {
	it('tags a player on an approved holiday in that week', () => {
		const away = new Map([['p1', new Set([2])]]);
		const c = { ...cardContext({ ...season, roundsPerWeek: 2 }, people, null, NOW), away };
		expect(matchCard(match({ round: 3 }), c).props.sides.map((x) => x.tag)).toEqual([
			'On holiday',
			null
		]);
		expect(matchCard(match({ round: 1 }), c).props.sides[0].tag).toBeNull();
		expect(matchCard(match({ round: 3, stage: 'playoff' }), c).props.sides[0].tag).toBeNull();
		// Played, or the player dropped (void): the tag has nothing left to say.
		expect(matchCard(match({ round: 3, ...reported }), c).props.sides[0].tag).toBeNull();
		const gone = people.map((p) => (p.playerId === 'p1' ? { ...p, dropped: true } : p));
		const d = { ...cardContext({ ...season, roundsPerWeek: 2 }, gone, null, NOW), away };
		expect(matchCard(match({ round: 3 }), d).props.sides[0].tag).toBeNull();
	});
});

describe('titles', () => {
	it('come from titlesOf on the pages that opt in; an erased player has none', () => {
		const titles = titlesOf([
			{ ...people[0], titleAchievement: 'dice-bronze', badgeAchievement: null },
			{ ...people[1], titleAchievement: 'first-blood', badgeAchievement: null }, // gives no title
			{ ...people[2], former: true, titleAchievement: 'dice-bronze', badgeAchievement: null }
		]);
		expect([...titles]).toEqual([['p1', 'Lucky Roller']]);
		const sides = (c: ReturnType<typeof ctx>) => matchCard(match(), c).props.sides;
		expect(sides({ ...ctx(), titles }).map((s) => s.title)).toEqual(['Lucky Roller', null]);
		expect(sides(ctx()).map((s) => s.title)).toEqual([null, null]); // plain by default
		const gone = people.map((p) => (p.playerId === 'p1' ? { ...p, former: true } : p));
		expect(sides({ ...cardContext(season, gone, null, NOW), titles })[0].title).toBeNull();
	});
});

describe('withBadges', () => {
	it('adds each side its badge, leaving the card as it was', () => {
		const FB = {
			name: 'First Blood',
			description: 'Win the first game of a match.',
			icon: '/achievements/items/first-blood.png',
			rank: 'bronze' as const
		};
		const m = match();
		const card = matchCard(m, ctx());
		const badged = withBadges(card, (id) => (id === m.p1Id ? FB : null), m);
		expect(badged.props.sides.map((s) => s.badge)).toEqual([FB, null]);
		expect(card.props.sides.map((s) => s.badge)).toEqual([null, null]); // plain by default, and untouched
	});
});

describe('Holiday revoked tag', () => {
	it('tags a player whose holiday covering that week was revoked; approved wins', () => {
		const revoked = new Map([
			['p1', new Set([2])],
			['p2', new Set([2, 3])]
		]);
		const away = new Map([['p2', new Set([2])]]);
		const s = { ...season, publishedRound: 2, roundsPerWeek: 2 };
		const c = { ...cardContext(s, people, null, NOW), away, revoked };
		expect(matchCard(match({ round: 3 }), c).props.sides.map((x) => x.tag)).toEqual([
			'Holiday revoked',
			'On holiday'
		]);
		expect(matchCard(match({ round: 5 }), c).props.sides.map((x) => x.tag)).toEqual([
			null,
			'Holiday revoked'
		]);
		expect(matchCard(match({ round: 1 }), c).props.sides.map((x) => x.tag)).toEqual([null, null]);
		// Published: the match is no longer early, so only On holiday is left.
		const out = { ...cardContext({ ...s, publishedRound: 3 }, people, null, NOW), away, revoked };
		expect(matchCard(match({ round: 3 }), out).props.sides.map((x) => x.tag)).toEqual([
			null,
			'On holiday'
		]);
	});
});
