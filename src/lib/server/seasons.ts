import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	between,
	count,
	desc,
	eq,
	inArray,
	isNotNull,
	isNull,
	ne,
	sql
} from 'drizzle-orm';
import { currentRound, cutFinish, roundName } from '#lib/league/bracket.ts';
import { look } from '#lib/league/cosmetics.ts';
import { defaultGroupCount, splitGroups } from '#lib/league/groups.ts';
import { published } from '#lib/league/publish.ts';
import { roundCount } from '#lib/league/roundRobin.ts';
import { buildSchedule } from '#lib/league/schedule.ts';
import { standings } from '#lib/league/standings.ts';
import {
	currentWeek,
	lastRoundDay,
	reportingClosed,
	roundsOfWeek,
	weekOf
} from '#lib/league/time.ts';
import { seasonFields, seasonPhases, type SeasonFields, type SeasonStatus } from '#lib/season.ts';
import { awardSeason } from '#lib/server/achievements.ts';
import { withMastery } from '#lib/server/cosmetics.ts';
import { db } from '#lib/server/db/index.ts';
import { setPlayerRoles, type RoleChange } from '#lib/server/discord.ts';
import { audit, entries, former, matches, players, seasons } from '#lib/server/db/schema.ts';
import { droppedIds } from '#lib/league/status.ts';
import {
	clearTiebreaks,
	playerMatches,
	publicMatches,
	type Match,
	type Tx
} from '#lib/server/matches.ts';
import { cutState } from '#lib/server/topCut.ts';

export type Season = typeof seasons.$inferSelect;

// Every season lookup goes through this so soft-deleted seasons never show up.
const live = isNull(seasons.deletedAt);
const running = inArray(seasons.status, ['signup', 'groups', 'play', 'topcut']);

// The season by slug, drafts included; null if missing or deleted.
export const findSeason = (slug: string) =>
	db
		.select()
		.from(seasons)
		.where(and(eq(seasons.slug, slug), live))
		.get() ?? null;

export function getSeason(slug: string, viewer: App.Locals['user']): Season {
	const season = findSeason(slug);
	if (!season || (season.status === 'draft' && !viewer?.isOrganizer))
		error(404, 'Season not found');
	return season;
}

// Season sub-pages have nothing to show for a draft; only the season page previews drafts.
export function publicSeason(slug: string, viewer: App.Locals['user']): Season {
	const season = getSeason(slug, viewer);
	if (season.status === 'draft') error(404, 'Season not found');
	return season;
}

// Only one season runs (signup → play) at a time; drafts and finished seasons don't count.
export const runningSeason = (exceptId: number) =>
	db
		.select({ name: seasons.name, slug: seasons.slug })
		.from(seasons)
		.where(and(running, ne(seasons.id, exceptId), live))
		.get();

export const matchCount = (seasonId: number) =>
	db.select({ n: count() }).from(matches).where(eq(matches.seasonId, seasonId)).get()!.n;

// Soft delete: records who and when, and frees the slug ('~' can't appear in a real slug).
export function deleteSeason(season: Season, deletedBy: string) {
	db.update(seasons)
		.set({ deletedAt: new Date(), deletedBy, slug: `${season.slug}~deleted-${season.id}` })
		.where(eq(seasons.id, season.id))
		.run();
	syncSeasonRoles(season.id);
}

export const allSeasons = () =>
	db.select().from(seasons).where(live).orderBy(desc(seasons.id)).all();

export const latestSeason = (status: 'draft' | 'not-draft') =>
	db
		.select()
		.from(seasons)
		.where(
			and(status === 'draft' ? eq(seasons.status, 'draft') : ne(seasons.status, 'draft'), live)
		)
		.orderBy(desc(seasons.id))
		.limit(1)
		.get();

export const slugTaken = (slug: string, exceptId = -1) =>
	!!db
		.select({ id: seasons.id })
		.from(seasons)
		.where(and(eq(seasons.slug, slug), ne(seasons.id, exceptId)))
		.get();

export function createSeason(values: SeasonFields) {
	db.insert(seasons).values(values).run();
}

// Changes to a public season are audited; a draft is private and edited freely.
const AUDITED = [
	'name',
	'startDate',
	'roundsPerWeek',
	'deadline',
	'topCutSize',
	'maxPlayers',
	'groupSize'
] as const;
export function updateSeason(season: Season, values: SeasonFields, actorId: string) {
	// Compare form-shaped values, so a NULL column the form fills with a default isn't a change.
	const before = seasonFields(season);
	const changed = AUDITED.filter((k) => before[k] !== values[k]);
	db.transaction((tx) => {
		tx.update(seasons).set(values).where(eq(seasons.id, season.id)).run();
		if (season.status === 'draft' || !changed.length) return;
		const pick = (o: SeasonFields) => Object.fromEntries(changed.map((k) => [k, o[k]]));
		tx.insert(audit)
			.values({
				seasonId: season.id,
				actorId,
				action: 'season',
				before: pick(before),
				after: pick(values)
			})
			.run();
	});
}

export function setStatus(id: number, status: SeasonStatus) {
	db.update(seasons).set({ status }).where(eq(seasons.id, id)).run();
}

// `cosmetics`: with the mastery ranks of the players who wear a legend (withMastery), for the
// pages and API lists that draw a title or badge. Everyone else skips that read.
export function seasonEntries(seasonId: number, { cosmetics = false } = {}) {
	const list = db
		.select({
			playerId: players.id,
			displayName: players.displayName,
			avatar: players.avatar,
			former: former(),
			titleAchievement: players.titleAchievement,
			badgeAchievement: players.badgeAchievement,
			group: entries.group,
			dropped: entries.dropped,
			tiebreak: entries.tiebreak
		})
		.from(entries)
		.innerJoin(players, eq(entries.playerId, players.id))
		.where(eq(entries.seasonId, seasonId))
		.orderBy(asc(players.displayName))
		.all();
	return withMastery(list, cosmetics);
}

export type SeasonEntry = ReturnType<typeof seasonEntries>[number];

// The Discord player role mirrors the DB (spec: Player role sync): a player has it while entered,
// not dropped, in a running season. Every change re-derives it, so a stale or repeated event
// can't take the role from someone still playing. Fire-and-forget, like the webhooks.
export function syncPlayerRoles(playerIds: string[]) {
	if (!playerIds.length) return;
	const playing = new Set(
		db
			.select({ id: entries.playerId })
			.from(entries)
			.innerJoin(seasons, eq(entries.seasonId, seasons.id))
			.where(and(inArray(entries.playerId, playerIds), eq(entries.dropped, false), running, live))
			.all()
			.map((e) => e.id)
	);
	const changes = db
		.select({ id: players.id, discordId: players.discordId })
		.from(players)
		.where(and(inArray(players.id, playerIds), isNotNull(players.discordId)))
		.all()
		.map((p): RoleChange => [p.discordId!, playing.has(p.id)]);
	if (changes.length) void setPlayerRoles(changes);
}

export const syncSeasonRoles = (seasonId: number) =>
	syncPlayerRoles(
		db
			.select({ id: entries.playerId })
			.from(entries)
			.where(eq(entries.seasonId, seasonId))
			.all()
			.map((e) => e.id)
	);

// When each player signed up. Organizers only: public pages never get these.
export const signupTimes = (seasonId: number) =>
	new Map(
		db
			.select({ playerId: entries.playerId, at: entries.createdAt })
			.from(entries)
			.where(eq(entries.seasonId, seasonId))
			.all()
			.map((r) => [r.playerId, r.at])
	);

export function addEntry(seasonId: number, playerId: string) {
	db.insert(entries).values({ seasonId, playerId }).onConflictDoNothing().run();
	syncPlayerRoles([playerId]);
}

export function removeEntry(seasonId: number, playerId: string) {
	db.delete(entries)
		.where(and(eq(entries.seasonId, seasonId), eq(entries.playerId, playerId)))
		.run();
	syncPlayerRoles([playerId]);
}

// Voids every match of the player (derived from `dropped`); kept in the DB, out of the standings.
// Pass `tx` to drop as part of a bigger change (erasure).
export function dropPlayer(seasonId: number, playerId: string, actorId: string, tx?: Tx): void {
	// Erasure passes `tx` and takes the role itself.
	if (!tx) {
		db.transaction((t) => dropPlayer(seasonId, playerId, actorId, t));
		return syncPlayerRoles([playerId]);
	}
	tx.update(entries)
		.set({ dropped: true })
		.where(and(eq(entries.seasonId, seasonId), eq(entries.playerId, playerId)))
		.run();
	clearTiebreaks(tx, seasonId);
	tx.insert(audit)
		.values({ seasonId, actorId, action: 'drop', after: { dropped: playerId } })
		.run();
}

// Fixes a mistaken drop: the player's matches count again.
export function cancelDrop(seasonId: number, playerId: string, actorId: string) {
	db.transaction((tx) => {
		tx.update(entries)
			.set({ dropped: false })
			.where(and(eq(entries.seasonId, seasonId), eq(entries.playerId, playerId)))
			.run();
		clearTiebreaks(tx, seasonId);
		tx.insert(audit)
			.values({ seasonId, actorId, action: 'undrop', after: { undropped: playerId } })
			.run();
	});
	awardSeason(db, seasonId);
	syncPlayerRoles([playerId]);
}

export function setTiebreaks(seasonId: number, order: string[], actorId: string) {
	db.transaction((tx) => {
		order.forEach((playerId, i) =>
			tx
				.update(entries)
				.set({ tiebreak: i + 1 })
				.where(and(eq(entries.seasonId, seasonId), eq(entries.playerId, playerId)))
				.run()
		);
		tx.insert(audit).values({ seasonId, actorId, action: 'tiebreak', after: { order } }).run();
	});
}

export function finalizeSeason(seasonId: number, actorId: string, topCut: boolean) {
	db.transaction((tx) => {
		tx.update(seasons)
			.set({ status: topCut ? 'topcut' : 'finished' })
			.where(eq(seasons.id, seasonId))
			.run();
		tx.insert(audit).values({ seasonId, actorId, action: 'finalize' }).run();
	});
	awardSeason(db, seasonId);
	if (!topCut) syncSeasonRoles(seasonId);
}

export function publishWeek(
	seasonId: number,
	week: number,
	rounds: [number, number],
	actorId: string
) {
	db.transaction((tx) => {
		tx.update(seasons).set({ publishedRound: rounds[1] }).where(eq(seasons.id, seasonId)).run();
		const early = tx
			.select({ id: matches.id })
			.from(matches)
			.where(
				and(
					eq(matches.seasonId, seasonId),
					eq(matches.stage, 'group'),
					between(matches.round, rounds[0], rounds[1]),
					isNotNull(matches.reportedBy)
				)
			)
			.get();
		if (early) clearTiebreaks(tx, seasonId); // early results now count, so standings may change
		tx.insert(audit)
			.values({ seasonId, actorId, action: 'publish', after: { week, rounds } })
			.run();
	});
	awardSeason(db, seasonId);
}

export function setGroup(seasonId: number, playerId: string, group: number) {
	db.update(entries)
		.set({ group })
		.where(and(eq(entries.seasonId, seasonId), eq(entries.playerId, playerId)))
		.run();
}

// Back to signup: clears the draw so people can join or withdraw again; closing signup redraws.
export function reopenSignup(seasonId: number) {
	db.transaction((tx) => {
		tx.update(entries).set({ group: null }).where(eq(entries.seasonId, seasonId)).run();
		tx.update(seasons).set({ status: 'signup' }).where(eq(seasons.id, seasonId)).run();
	});
}

export function drawGroups(seasonId: number, groupSize: number) {
	const ids = seasonEntries(seasonId).map((e) => e.playerId);
	const groups = splitGroups(ids, defaultGroupCount(ids.length, groupSize));
	db.transaction(() => groups.forEach((g, i) => g.forEach((id) => setGroup(seasonId, id, i + 1))));
}

// Entries split by group number (1-based); index 0 is group 1.
export function groupsOf(list: SeasonEntry[]): SeasonEntry[][] {
	const count = Math.max(0, ...list.map((e) => e.group ?? 0));
	return Array.from({ length: count }, (_, i) => list.filter((e) => e.group === i + 1));
}

// The earliest deadline that fits every round of the drawn groups; null before the draw.
export function earliestDeadline(seasonId: number, startDate: string, roundsPerWeek: number) {
	const rounds = Math.max(0, ...groupsOf(seasonEntries(seasonId)).map((g) => roundCount(g.length)));
	return rounds ? lastRoundDay(startDate, roundsPerWeek, rounds) : null;
}

export function lockGroups(seasonId: number) {
	const groups = groupsOf(seasonEntries(seasonId)).map((g) => g.map((e) => e.playerId));
	const schedule = buildSchedule(groups);
	db.transaction((tx) => {
		tx.insert(matches)
			.values(
				schedule.map((m) => ({ seasonId, group: m.group, round: m.round, p1Id: m.p1, p2Id: m.p2 }))
			)
			.run();
		tx.update(seasons).set({ status: 'play' }).where(eq(seasons.id, seasonId)).run();
	});
}

export function groupStandings(
	season: Season,
	list: SeasonEntry[],
	all: Match[] = publicMatches(season)
) {
	const closed = reportingClosed(season.deadline, new Date());
	return groupsOf(list).map((g, i) => {
		const by = new Map(g.map((e) => [e.playerId, e]));
		const ms = all.filter((m) => m.group === i + 1);
		const results = ms.map((m) => ({
			p1: m.p1Id,
			p2: m.p2Id,
			p1Games: m.p1Games,
			p2Games: m.p2Games
		}));
		return {
			group: i + 1,
			size: g.length,
			rounds: Math.max(0, ...ms.map((m) => m.round)),
			dropped: g.filter((e) => e.dropped),
			rows: standings(g, results, closed).map((r) => {
				const e = by.get(r.playerId)!;
				const { title, badge } = look(e);
				return {
					...r,
					name: e.displayName,
					avatar: e.avatar,
					former: e.former,
					title: e.former ? null : title,
					badge
				};
			})
		};
	});
}
export type GroupStanding = ReturnType<typeof groupStandings>[number];

// Where the season stands this week, for the phase bar and the week headline.
export function seasonProgress(season: Season, groups: GroupStanding[], now = new Date()) {
	const cut = season.status === 'topcut' || season.status === 'finished' ? cutState(season) : null;
	const cutNow = cut?.published ? currentRound(cut.rounds) : -1;
	const cutRound = cutNow >= 0 ? roundName(cutNow + 1, cut!.rounds.length) : null;
	const closed = reportingClosed(season.deadline, now);
	const week = currentWeek(season.startDate, now);
	const maxRound = Math.max(0, ...groups.map((g) => g.rounds));
	const weeks = weekOf(maxRound, season.roundsPerWeek);
	const rounds = roundsOfWeek(week, season.roundsPerWeek, maxRound);
	const sizes = groups.map((g) => g.size);
	return {
		closed,
		week,
		weeks,
		rounds,
		cut,
		cutRound,
		phases: seasonPhases(season, {
			week,
			weeks,
			rounds,
			groups: sizes,
			closed,
			cut: cut?.published
				? (cutRound ?? 'Done')
				: season.status === 'topcut'
					? 'Being set up'
					: undefined
		})
	};
}

// The header links your name to your player page: the season being viewed if you're in it,
// else your newest season.
export function myPlayerPage(playerId: string, slug?: string) {
	const s = db
		.select({ slug: seasons.slug })
		.from(entries)
		.innerJoin(seasons, eq(entries.seasonId, seasons.id))
		.where(and(eq(entries.playerId, playerId), ne(seasons.status, 'draft'), live))
		.orderBy(desc(sql`${seasons.slug} = ${slug ?? ''}`), desc(seasons.id))
		.limit(1)
		.get();
	return s ? `/seasons/${s.slug}/players/${playerId}` : null;
}

// Every public season a player entered, newest first, with their final or current place.
// ponytail: standings per season; fine for a handful of seasons a year.
export function playerSeasons(playerId: string) {
	return db
		.select({ season: seasons })
		.from(entries)
		.innerJoin(seasons, eq(entries.seasonId, seasons.id))
		.where(and(eq(entries.playerId, playerId), ne(seasons.status, 'draft'), live))
		.orderBy(desc(seasons.id))
		.all()
		.map(({ season }) => {
			const list = seasonEntries(season.id);
			const me = list.find((e) => e.playerId === playerId)!;
			const g = groupStandings(season, list).find((g) => g.group === me.group);
			const i = g?.rows.findIndex((r) => r.playerId === playerId) ?? -1;
			return {
				season,
				me,
				row: g && i >= 0 ? g.rows[i] : null,
				rank: i + 1,
				size: g?.size ?? 0,
				matches: published(playerMatches(season.id, playerId), season.publishedRound),
				dropped: droppedIds(list),
				cut:
					season.status === 'topcut' || season.status === 'finished'
						? cutFinish(cutState(season).rounds, playerId)
						: null
			};
		});
}
export type PlayerSeason = ReturnType<typeof playerSeasons>[number];

// One line per season for the player and career pages.
export const seasonHistory = (list: PlayerSeason[]) =>
	list.map(({ season, me, row, rank, size, cut }) => ({
		slug: season.slug,
		name: season.name,
		group: me.group,
		dropped: me.dropped,
		place: row?.played ? `#${rank} of ${size}` : '—',
		points: row?.played ? `${row.points} pts` : '—',
		record: row?.played ? `${row.wins}–${row.draws}–${row.losses}` : '—',
		cut
	}));
