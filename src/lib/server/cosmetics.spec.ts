import { isRedirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	actions as careerActions,
	load as careerPage
} from '../../routes/players/[id]/+page.server.ts';
import { load as schedulePage } from '../../routes/seasons/[slug]/schedule/+page.server.ts';
import { load as matchPage } from '../../routes/seasons/[slug]/matches/[id]/+page.server.ts';
import { load as topCutPage } from '../../routes/seasons/[slug]/top-cut/+page.server.ts';
import { load as seasonPlayerPage } from '../../routes/seasons/[slug]/players/[id]/+page.server.ts';
import { ACHIEVEMENTS } from '#lib/league/achievements.ts';
import type { Card } from '#lib/matchCard.ts';
import { db } from '#lib/server/db/index.ts';
import { matches, playerAchievements, players, seasons } from '#lib/server/db/schema.ts';
import { groupStandings, seasonEntries } from '#lib/server/seasons.ts';
import { publishCut } from '#lib/server/topCut.ts';
import { equip, ownedAchievements } from '#lib/server/cosmetics.ts';
import { seedEntries, seedMatch, seedPlayers, seedSeason } from '#lib/server/test/seed.ts';

const earn = (playerId: string, ids: string[]) =>
	db
		.insert(playerAchievements)
		.values(
			ids.map((achievementId) => ({
				playerId,
				achievementId,
				unlockedAt: new Date(),
				seasonId: null
			}))
		)
		.run();
const FB = {
	name: 'First Blood',
	description: 'Win the first game of a match.',
	icon: '/achievements/items/first-blood.png',
	rank: 'bronze' as const
};
const slots = (id: string) => {
	const p = db.select().from(players).where(eq(players.id, id)).get()!;
	return [p.titleAchievement, p.badgeAchievement];
};

describe('equip', () => {
	it('saves owned achievements in both slots', () => {
		seedPlayers(2);
		earn('p1', ['first-blood', 'champion']);
		expect(ownedAchievements('p1')).toEqual(new Set(['first-blood', 'champion']));
		expect(equip('p1', { title: 'champion', badge: 'first-blood' })).toBeNull();
		expect(slots('p1')).toEqual(['champion', 'first-blood']);
		expect(slots('p2')).toEqual([null, null]);
	});

	it('refuses an achievement the player does not own, saving nothing', () => {
		seedPlayers(2);
		earn('p1', ['dice-bronze']);
		earn('p2', ['champion']);
		expect(equip('p1', { title: 'dice-bronze', badge: 'champion' })).toBe('badge');
		expect(slots('p1')).toEqual([null, null]);
	});

	it('refuses an achievement that gives no title as a title, like an unowned one', () => {
		seedPlayers(1);
		earn('p1', ['first-blood']);
		expect(equip('p1', { title: 'first-blood', badge: 'first-blood' })).toBe('title');
		expect(slots('p1')).toEqual([null, null]);
		expect(equip('p1', { badge: 'first-blood' })).toBeNull();
	});

	it('refuses an id no longer in the list', () => {
		seedPlayers(1);
		earn('p1', ['first-blood', 'renamed-bronze']);
		expect(equip('p1', { title: 'renamed-bronze', badge: null })).toBe('title');
	});

	it('clears a slot', () => {
		seedPlayers(1);
		earn('p1', ['first-blood', 'champion']);
		equip('p1', { title: 'champion', badge: 'first-blood' });
		expect(equip('p1', { title: null, badge: 'first-blood' })).toBeNull();
		expect(slots('p1')).toEqual([null, 'first-blood']);
	});
});

type User = NonNullable<App.Locals['user']>;
const as = (id: string): User => ({ id, displayName: id, avatar: null, isOrganizer: false });
const event = (id: string, user: User | null, form: Record<string, string> = {}) => {
	const url = new URL(`http://localhost/players/${id}`);
	const body = new FormData();
	for (const [k, v] of Object.entries(form)) body.set(k, v);
	return {
		params: { id },
		url,
		locals: { user, session: user && { id: 'sess', accessToken: 'tok' } },
		request: new Request(url, { method: 'POST', body })
	} as never;
};
const customize = (id: string, user: User | null, form: Record<string, string>) =>
	careerActions.customize!(event(id, user, form));
const career = async (id: string, user: User | null) =>
	(await careerPage(event(id, user))) as Exclude<Awaited<ReturnType<typeof careerPage>>, void>;
const inSeason = () => {
	seedPlayers(2);
	seedEntries(seedSeason({ status: 'play' }).id, ['p1', 'p2'], 1);
	earn('p1', ['first-blood', 'champion']);
};

describe('career page', () => {
	it('a missing field leaves its slot alone; an empty one clears it', async () => {
		inSeason();
		await customize('p1', as('p1'), { title: 'champion', badge: 'first-blood' });
		await customize('p1', as('p1'), {}); // a post that names neither slot
		expect(slots('p1')).toEqual(['champion', 'first-blood']);
		await customize('p1', as('p1'), { title: '' });
		expect(slots('p1')).toEqual([null, 'first-blood']);
	});

	it('the owner equips, and everyone sees the look', async () => {
		inSeason();
		expect(
			await customize('p1', as('p1'), {
				title: 'champion',
				badge: 'first-blood'
			})
		).toEqual({
			message:
				'Profile updated. Your title shows in standings and match rows, your badge in standings and the bracket.'
		});
		const d = await career('p1', null);
		expect(d.cosmetics).toEqual({
			title: 'Champion',
			badge: {
				name: 'First Blood',
				description: 'Win the first game of a match.',
				icon: '/achievements/items/first-blood.png',
				rank: 'bronze'
			}
		});
		expect(d.customize).toBeNull();
	});

	it('only the owner gets the Customize form, with their earned choices', async () => {
		inSeason();
		expect((await career('p1', as('p2'))).customize).toBeNull();
		const mine = (await career('p1', as('p1'))).customize!;
		expect(mine.choices.badges.map((o: { id: string }) => o.id)).toEqual([
			'champion',
			'first-blood'
		]);
		expect(mine.equipped).toEqual({ title: null, badge: null });
		expect(mine.left).toBe(ACHIEVEMENTS.length - 2);
	});

	it("refuses another player's profile and logged-out visitors", async () => {
		inSeason();
		earn('p2', ['first-blood']);
		const r = (await customize('p1', as('p2'), { title: 'first-blood', badge: '' })) as {
			status: number;
		};
		expect(r.status).toBe(403);
		expect(slots('p1')).toEqual([null, null]);
		try {
			await customize('p1', null, { title: 'first-blood' });
			throw new Error('expected a redirect');
		} catch (e) {
			expect(isRedirect(e) && e.location).toMatch(/^\/auth\/login/);
		}
	});

	it('a title-less achievement stored as a title (old dev data) shows nothing, without an error', async () => {
		inSeason();
		db.update(players)
			.set({ titleAchievement: 'first-blood', badgeAchievement: 'first-blood' })
			.where(eq(players.id, 'p1'))
			.run();
		expect((await career('p1', null)).cosmetics).toMatchObject({ title: null, badge: FB });
		const mine = (await career('p1', as('p1'))).customize!;
		expect(mine.choices.titles.map((o: { id: string }) => o.id)).toEqual(['champion']);
		expect(await customize('p1', as('p1'), { title: '', badge: 'first-blood' })).toMatchObject({
			message: expect.any(String)
		});
		expect(slots('p1')).toEqual([null, 'first-blood']);
	});

	it('refuses an unearned achievement with a message, and clears with empty values', async () => {
		inSeason();
		const r = (await customize('p1', as('p1'), { title: 'dynasty', badge: '' })) as {
			status: number;
			data: { customizeError: string };
		};
		expect(r.status).toBe(400);
		expect(r.data.customizeError).toBe('You can’t wear that title yet.');
		const none = (await customize('p1', as('p1'), { title: 'first-blood', badge: '' })) as {
			status: number;
			data: { customizeError: string };
		};
		expect(none.status).toBe(400);
		expect(none.data.customizeError).toBe('That achievement gives no title.');
		await customize('p1', as('p1'), { title: 'champion', badge: '' });
		expect(slots('p1')).toEqual(['champion', null]);
		await customize('p1', as('p1'), { title: '', badge: '' });
		expect(slots('p1')).toEqual([null, null]);
	});
});

it('the season player page shows the same look', async () => {
	inSeason();
	equip('p1', { title: 'champion', badge: null });
	const d = (await seasonPlayerPage({
		params: { slug: 's1', id: 'p1' },
		locals: { user: null, session: null },
		url: new URL('http://localhost/x')
	} as never)) as { cosmetics: unknown };
	expect(d.cosmetics).toEqual({ title: 'Champion', badge: null });
});

it('standings rows carry the title and badge', () => {
	inSeason();
	equip('p1', { title: 'champion', badge: 'first-blood' });
	const s = db.select().from(seasons).get()!;
	const rows = groupStandings(s, seasonEntries(s.id))[0].rows;
	expect(rows.find((r) => r.playerId === 'p1')).toMatchObject({ title: 'Champion', badge: FB });
	expect(rows.find((r) => r.playerId === 'p2')).toMatchObject({ title: null, badge: null });
});

describe('top cut', () => {
	// Two groups of three, all played, top 2 per group: p1 and p4 seed first.
	const cut = () => {
		seedPlayers(6);
		const id = seedSeason({ status: 'topcut', topCutSize: 2, publishedRound: 9 }).id;
		seedEntries(id, ['p1', 'p2', 'p3'], 1);
		seedEntries(id, ['p4', 'p5', 'p6'], 2);
		for (const [g, a, b, c] of [
			[1, 'p1', 'p2', 'p3'],
			[2, 'p4', 'p5', 'p6']
		] as const)
			for (const [x, y] of [
				[a, b],
				[a, c],
				[b, c]
			])
				seedMatch({
					seasonId: id,
					group: g,
					round: 1,
					p1Id: x,
					p2Id: y,
					p1Games: 2,
					p2Games: 0,
					reportedBy: x
				});
		const season = db.select().from(seasons).where(eq(seasons.id, id)).get()!;
		publishCut(season, null, 'p1');
		earn('p1', ['first-blood']);
		equip('p1', { badge: 'first-blood' });
		return season;
	};
	const ev = (slug: string) =>
		({
			params: { slug },
			locals: { user: null, session: null },
			url: new URL('http://localhost/x')
		}) as never;

	it('bracket slots and cards carry the badge', async () => {
		cut();
		const d = (await topCutPage(ev('s1'))) as {
			rounds: {
				slots: {
					p1: { id: string; badge: unknown } | null;
					card: { props: { sides: { badge?: unknown }[] } } | null;
				}[];
			}[];
		};
		const slot = d.rounds[0].slots.find((s) => s.p1?.id === 'p1')!;
		expect(slot.p1!.badge).toEqual(FB);
		expect(slot.card!.props.sides[0].badge).toEqual(FB);
	});

	it('other cards show no badge', async () => {
		cut();
		const d = (await schedulePage(ev('s1'))) as unknown;
		expect(JSON.stringify(d)).not.toContain('first-blood.png');
	});
});

describe('mastery', () => {
	// p1 plays Jinx in `n` counted matches against p2, in a season where all rounds are public.
	const jinx = (n: number) => {
		seedPlayers(3);
		const id = seedSeason({ status: 'play', publishedRound: 9 }).id;
		seedEntries(id, ['p1', 'p2', 'p3'], 1);
		return Array.from({ length: n }, (_, i) =>
			seedMatch({
				seasonId: id,
				group: 1,
				round: 1,
				p1Id: 'p1',
				p2Id: 'p2',
				p1Games: 2,
				p2Games: 0,
				p1Legend: 'Jinx',
				p2Legend: 'Ahri',
				reportedBy: 'p1',
				reportedAt: new Date(Date.UTC(2026, 0, i + 1))
			})
		);
	};
	const JINX = {
		name: 'Jinx · Bronze',
		description: 'Bronze mastery: 3 or more matches as Jinx.',
		icon: '/achievements/champions/jinx.png',
		rank: 'bronze'
	};

	it('equips a ranked legend, and refuses an unranked or unknown one', async () => {
		jinx(3);
		const pick = (title: string) => customize('p1', as('p1'), { title, badge: 'mastery:jinx' });
		for (const bad of ['mastery:ahri', 'mastery:nobody'])
			expect(await pick(bad)).toMatchObject({ status: 400 });
		expect(slots('p1')).toEqual([null, null]);
		expect(await pick('mastery:jinx')).toEqual({
			message:
				'Profile updated. Your title shows in standings and match rows, your badge in standings and the bracket.'
		});
		expect(slots('p1')).toEqual(['mastery:jinx', 'mastery:jinx']);
		expect((await career('p1', null)).cosmetics).toEqual({ title: 'Bronze Jinx', badge: JINX });
	});

	it("is refused on someone else's page, and for a rank only another player holds", async () => {
		jinx(3);
		const other = (await customize('p1', as('p2'), { title: 'mastery:jinx', badge: '' })) as {
			status: number;
		};
		expect(other.status).toBe(403);
		expect(equip('p2', { title: 'mastery:jinx', badge: null })).toBe('title'); // p1's Jinx, not p2's
		expect(slots('p2')).toEqual([null, null]);
	});

	it('offers the ranked legends in Customize, after the achievements', async () => {
		jinx(3);
		earn('p1', ['dice-bronze']);
		const c = (await career('p1', as('p1'))).customize!;
		expect(c.choices.titles.map((o: { label: string }) => o.label)).toEqual([
			'Lucky Roller',
			'Bronze Jinx'
		]);
		expect(c.left).toBe(ACHIEVEMENTS.length - 1);
	});

	it('standings read mastery only for the players who wear a legend', () => {
		jinx(3);
		equip('p1', { title: null, badge: 'mastery:jinx' });
		const s = db.select().from(seasons).get()!;
		expect(seasonEntries(s.id).some((e) => e.mastery)).toBe(false); // opt-in
		const list = seasonEntries(s.id, { cosmetics: true });
		expect(list.find((e) => e.playerId === 'p1')!.mastery).toEqual({ Jinx: 'bronze' });
		expect(list.filter((e) => e.mastery).map((e) => e.playerId)).toEqual(['p1']);
		const rows = groupStandings(s, list)[0].rows;
		expect(rows.find((r) => r.playerId === 'p1')!.badge).toEqual(JINX);
	});

	it('match rows and the match page show worn titles, a legend from the batched read', async () => {
		const [m] = jinx(3);
		earn('p2', ['dice-bronze']);
		equip('p1', { title: 'mastery:jinx' });
		equip('p2', { title: 'dice-bronze' });
		const ev = (params: Record<string, string>) =>
			({
				params,
				locals: { user: null, session: null },
				url: new URL('http://localhost/x')
			}) as never;
		const titles = (c: Card | undefined) => c?.props.sides.map((s) => s.title);
		const want = ['Bronze Jinx', 'Lucky Roller'];
		const sched = (await schedulePage(ev({ slug: 's1' }))) as { sections: { cards: Card[] }[] };
		expect(titles(sched.sections.flatMap((s) => s.cards).find((c) => c.id === m.id))).toEqual(want);
		const mine = (await seasonPlayerPage(ev({ slug: 's1', id: 'p2' }))) as { matches: Card[] };
		expect(titles(mine.matches.find((c) => c.id === m.id))).toEqual(want);
		const page = (await matchPage(ev({ slug: 's1', id: String(m.id) }))) as { titles: unknown };
		expect(page.titles).toEqual({ p1: 'Bronze Jinx', p2: 'Lucky Roller' });
	});

	it('a legend whose rank was lost stays in Customize and survives a save of the other slot', async () => {
		const ms = jinx(3);
		earn('p1', ['first-blood']);
		equip('p1', { title: 'mastery:jinx' });
		db.update(matches).set({ p1Legend: 'Vi' }).where(eq(matches.id, ms[0].id)).run();
		const c = (await career('p1', as('p1'))).customize!;
		expect(c.equipped.title).toBe('mastery:jinx');
		expect(c.choices.titles.find((o: { id: string }) => o.id === 'mastery:jinx')).toEqual({
			id: 'mastery:jinx',
			label: 'Jinx · no rank now'
		});
		expect(
			await customize('p1', as('p1'), { title: 'mastery:jinx', badge: 'first-blood' })
		).toMatchObject({ message: expect.any(String) });
		expect(slots('p1')).toEqual(['mastery:jinx', 'first-blood']);
		// Newly choosing it is still checked.
		expect(await customize('p1', as('p1'), { title: '', badge: 'mastery:jinx' })).toMatchObject({
			status: 400
		});
	});

	it('shows nothing once the rank is lost, keeps the slot, and moves up with the rank', () => {
		const ms = jinx(3);
		equip('p1', { title: 'mastery:jinx', badge: 'mastery:jinx' });
		const s = db.select().from(seasons).get()!;
		const badge = () =>
			groupStandings(s, seasonEntries(s.id, { cosmetics: true }))[0].rows.find(
				(r) => r.playerId === 'p1'
			)!.badge;
		db.update(matches).set({ p1Legend: 'Vi' }).where(eq(matches.id, ms[0].id)).run();
		expect(badge()).toBeNull();
		expect(slots('p1')).toEqual(['mastery:jinx', 'mastery:jinx']);
		db.update(matches).set({ p1Legend: 'Jinx' }).where(eq(matches.id, ms[0].id)).run();
		for (let i = 0; i < 4; i++)
			seedMatch({ ...ms[0], id: undefined, reportedAt: new Date(Date.UTC(2026, 1, i + 1)) });
		expect(badge()).toMatchObject({ name: 'Jinx · Silver', rank: 'silver' });
	});
});

describe('the cosmetics switch', () => {
	// The jar starts as `cookie`; the action sets exactly what the button names, whatever it held.
	const send = async (value: string | null, cookie?: string) => {
		const jar = new Map(cookie ? [['cosmetics', cookie]] : []);
		const cookies = {
			get: (k: string) => jar.get(k),
			set: (k: string, v: string) => jar.set(k, v),
			delete: (k: string) => jar.delete(k)
		};
		const url = new URL('http://localhost/players/p1?customize&tab=mastery&/cosmetics');
		const body = new FormData();
		if (value !== null) body.set('value', value);
		const event = {
			params: { id: 'p1' },
			url,
			cookies,
			request: new Request(url, { method: 'POST', body })
		};
		try {
			const r = (await careerActions.cosmetics!(event as never)) as { status: number };
			return { jar, status: r.status, location: null };
		} catch (e) {
			if (!isRedirect(e)) throw e;
			return { jar, status: e.status, location: e.location };
		}
	};

	it('hiding twice (a stale page, a double submit) stays hidden', async () => {
		const first = await send('off');
		expect(first.jar.get('cosmetics')).toBe('off');
		const again = await send('off', 'off');
		expect(again.jar.get('cosmetics')).toBe('off');
	});

	it('showing twice stays shown', async () => {
		expect((await send('on', 'off')).jar.has('cosmetics')).toBe(false);
		expect((await send('on')).jar.has('cosmetics')).toBe(false);
	});

	it('refuses anything but on or off, changing nothing', async () => {
		for (const v of [null, '', 'toggle']) {
			const r = await send(v, 'off');
			expect(r.status).toBe(400);
			expect(r.jar.get('cosmetics')).toBe('off');
		}
	});

	it('goes back to the same page, query and all', async () => {
		const r = await send('off');
		expect(r.status).toBe(303);
		expect(r.location).toBe('/players/p1?customize=&tab=mastery');
	});
});
