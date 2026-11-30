import { and, eq, isNotNull } from 'drizzle-orm';
import {
	bracket,
	bracketSize,
	cutLine,
	drawBracket,
	MAX_CUT,
	seedLabel,
	seedList,
	type Slot
} from '#lib/league/bracket.ts';
import { groupName } from '#lib/season.ts';
import { awardSeason } from '#lib/server/achievements.ts';
import { db } from '#lib/server/db/index.ts';
import { audit, entries, matches, seasons } from '#lib/server/db/schema.ts';
import type { Match, Tx } from '#lib/server/matches.ts';
import { dropReplays } from '#lib/server/replays.ts';
import {
	groupStandings,
	seasonEntries,
	syncSeasonRoles,
	type Season
} from '#lib/server/seasons.ts';

type Db = typeof db | Tx;

// Each group's line by the final standings (tiebreaks settled at finalize).
function qualifiers(season: Season) {
	const list = seasonEntries(season.id);
	const out = new Set(list.filter((e) => e.dropped || e.former).map((e) => e.playerId));
	const per = season.topCutSize ?? 0;
	const lines = groupStandings(season, list).map((g) => cutLine(g.rows, out, per));
	return {
		per,
		groups: lines.map((l) => l.qualifiers),
		bubbles: lines.flatMap((l) => l.bubble ?? []),
		list
	};
}

export function cutPreview(season: Season) {
	const { per, groups, bubbles, list } = qualifiers(season);
	const total = per * groups.length;
	const short = groups.findIndex((g) => g.length < per);
	const problem =
		total < 2
			? 'The top cut needs at least 2 players. Set the top cut per group on Season.'
			: total > MAX_CUT
				? `${total} players is more than the ${MAX_CUT} a bracket takes. Lower the top cut per group on Season.`
				: short >= 0
					? `${groupName(short + 1)} has only ${groups[short].length} players who can qualify. Lower the top cut per group on Season.`
					: null;
	const size = { per, total, bracket: bracketSize(total), byes: bracketSize(total) - total };
	if (problem) return { problem, size, firstRound: [] };
	const ids = groups.map((g) => g.map((r) => r.playerId));
	const slots = drawBracket(ids);
	const seedOf = new Map(seedList(ids).map((id, i) => [id, i + 1]));
	const name = (id: string | null) => {
		if (!id) return null;
		const e = list.find((x) => x.playerId === id)!;
		return { id, name: e.displayName, label: seedLabel(seedOf.get(id)!, groups.length) };
	};
	return {
		problem,
		size,
		slots,
		seedOf,
		bubbles,
		firstRound: Array.from({ length: slots.length / 2 }, (_, i) => ({
			p1: name(slots[2 * i]),
			p2: name(slots[2 * i + 1])
		}))
	};
}

// The published bracket: layout from entries.slot, seeds from entries.seed.
function cutEntries(tx: Db, seasonId: number) {
	const rows = tx
		.select({ playerId: entries.playerId, seed: entries.seed, slot: entries.slot })
		.from(entries)
		.where(and(eq(entries.seasonId, seasonId), isNotNull(entries.slot)))
		.all();
	const layout: (string | null)[] = Array(rows.length ? bracketSize(rows.length) : 0).fill(null);
	for (const r of rows) layout[r.slot!] = r.playerId;
	const seeds = new Map(rows.map((r) => [r.playerId, r.seed!]));
	return { layout, seedOf: (id: string) => seeds.get(id) ?? Infinity, seeds };
}

const cutRows = (tx: Db, seasonId: number) =>
	tx
		.select()
		.from(matches)
		.where(and(eq(matches.seasonId, seasonId), eq(matches.stage, 'playoff')))
		.all();

// For the main nav: the season's bracket is out.
export const cutPublished = (slug: string) =>
	!!db
		.select({ id: entries.seasonId })
		.from(entries)
		.innerJoin(seasons, eq(entries.seasonId, seasons.id))
		.where(and(eq(seasons.slug, slug), isNotNull(entries.slot)))
		.get();

export const cutRounds = (seasonId: number) => {
	const n = cutEntries(db, seasonId).layout.length;
	return n ? Math.log2(n) : 0;
};

export function cutState(season: { id: number }, tx: Db = db) {
	const { layout, seedOf, seeds } = cutEntries(tx, season.id);
	const rounds: Slot<Match>[][] = layout.length
		? bracket(layout, cutRows(tx, season.id), seedOf)
		: [];
	// Only the pages that print seed labels need the group count.
	let groupCount: number | undefined;
	const groups = () =>
		(groupCount ??= new Set(
			seasonEntries(season.id)
				.map((e) => e.group)
				.filter(Boolean)
		).size);
	const final = rounds.at(-1)?.[0];
	return {
		published: layout.length > 0,
		rounds,
		seeds,
		label: (id: string) => seedLabel(seeds.get(id)!, groups()),
		champion: final?.winner ?? null
	};
}

const CLEARED = {
	games: null,
	p1Games: null,
	p2Games: null,
	p1Legend: null,
	p2Legend: null,
	diceWinnerId: null,
	reportedBy: null,
	reportedAt: null,
	flaggedBy: null,
	flagReason: null,
	flagResolvedBy: null,
	flagResolvedAt: null,
	walkoverId: null
};

// The one writer of playoff rows: inserts a match once both players are known. When an edit
// changes who advanced, every later row that held the old players loses its result (audited) and
// is repointed once its players are known again. ponytail: re-reads after each fix; ≤ 31 matches.
export function syncBracket(tx: Tx, season: { id: number }, actorId: string) {
	for (;;) {
		const { layout, seedOf } = cutEntries(tx, season.id);
		if (!layout.length) return;
		const rows = cutRows(tx, season.id);
		const slots = bracket(layout, rows, seedOf).flat();
		const rowOf = (s: (typeof slots)[number]) =>
			rows.find((m) => m.round === s.round && m.slot === s.slot);
		const outdated = slots
			.map((s) => !s.match && rowOf(s))
			.find((m) => m && (m.reportedBy || m.walkoverId || m.flaggedBy));
		if (outdated) {
			tx.update(matches).set(CLEARED).where(eq(matches.id, outdated.id)).run();
			dropReplays(tx, [outdated.id]);
			tx.insert(audit)
				.values({
					seasonId: season.id,
					matchId: outdated.id,
					actorId,
					action: 'reset',
					after: { cleared: [outdated.p1Id, outdated.p2Id] }
				})
				.run();
			continue;
		}
		const stale = slots.find((s) => !s.bye && s.p1 && s.p2 && !s.match);
		if (!stale) return;
		const row = rowOf(stale);
		if (row)
			tx.update(matches)
				.set({ p1Id: stale.p1!, p2Id: stale.p2! })
				.where(eq(matches.id, row.id))
				.run();
		else
			tx.insert(matches)
				.values({
					seasonId: season.id,
					stage: 'playoff',
					round: stale.round,
					slot: stale.slot,
					p1Id: stale.p1!,
					p2Id: stale.p2!
				})
				.run();
	}
}

export function publishCut(
	season: Season,
	date: string | null,
	actorId: string,
	p = cutPreview(season)
) {
	if (p.problem || !p.slots || !p.bubbles) throw new Error(p.problem ?? 'Nothing to publish');
	db.transaction((tx) => {
		if (cutEntries(tx, season.id).layout.length)
			throw new Error('The top cut is already published');
		p.slots!.forEach((playerId, slot) => {
			if (playerId)
				tx.update(entries)
					.set({ seed: p.seedOf!.get(playerId)!, slot })
					.where(and(eq(entries.seasonId, season.id), eq(entries.playerId, playerId)))
					.run();
		});
		tx.update(seasons).set({ topCutDate: date }).where(eq(seasons.id, season.id)).run();
		tx.insert(audit)
			.values({
				seasonId: season.id,
				actorId,
				action: 'topcut',
				// The bubbles are fixed here, so Bubble can't move after the publish (achievements.ts).
				after: { size: p.size.total, date, bubbles: p.bubbles }
			})
			.run();
		syncBracket(tx, season, actorId);
	});
	awardSeason(db, season.id);
}

// A match waits while a result feeding it is flagged: the organizer's fix may change who plays it.
export function waitingOnFlag(season: { id: number }, m: Match) {
	const prev = cutState(season).rounds[m.round - 2];
	const s = m.slot ?? 0;
	return (
		!!prev &&
		[prev[2 * s], prev[2 * s + 1]].some((x) => !!x?.match?.flaggedBy && !x.match.flagResolvedAt)
	);
}

export function walkover(season: Season, m: Match, winnerId: string, actorId: string) {
	db.transaction((tx) => {
		tx.update(matches).set({ walkoverId: winnerId }).where(eq(matches.id, m.id)).run();
		tx.insert(audit)
			.values({
				seasonId: season.id,
				matchId: m.id,
				actorId,
				action: 'walkover',
				after: { winner: winnerId }
			})
			.run();
		syncBracket(tx, season, actorId);
	});
}

export function finishCut(season: Season, championId: string, actorId: string) {
	db.transaction((tx) => {
		tx.update(seasons).set({ status: 'finished' }).where(eq(seasons.id, season.id)).run();
		tx.insert(audit)
			.values({ seasonId: season.id, actorId, action: 'champion', after: { champion: championId } })
			.run();
	});
	awardSeason(db, season.id);
	syncSeasonRoles(season.id);
}
