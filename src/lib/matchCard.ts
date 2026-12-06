import { matchMode } from '#lib/league/report.ts';
import { droppedIds, isOverdue, isVoid } from '#lib/league/status.ts';
import type { WeekMap } from '#lib/league/holiday.ts';
import { isPublished, replaysPublic } from '#lib/league/publish.ts';
import { currentWeek, reportingClosed, weekOf } from '#lib/league/time.ts';
import { matchName, shortMatchName } from '#lib/league/bracket.ts';
import { groupName } from '#lib/season.ts';
import { look, type Badge, type Equipped } from '#lib/league/cosmetics.ts';

export type CardMatch = {
	id: number;
	group: number | null;
	round: number;
	p1Id: string;
	p2Id: string;
	p1Games: number | null;
	p2Games: number | null;
	p1Legend: string | null;
	p2Legend: string | null;
	diceWinnerId: string | null;
	reportedBy: string | null;
	flaggedBy: string | null;
	flagResolvedAt: Date | null;
	stage?: 'group' | 'playoff';
	slot?: number | null;
	walkoverId?: string | null;
	p1PublishReplay?: boolean;
	p2PublishReplay?: boolean;
};
type Person = {
	playerId: string;
	displayName: string;
	avatar: string | null;
	dropped: boolean;
	former: boolean;
};
type CardSeason = {
	slug: string;
	status: string;
	deadline: string | null;
	startDate: string | null;
	roundsPerWeek: number;
	publishedRound: number;
};
export type Status = 'scheduled' | 'reported' | 'flagged' | 'void' | 'overdue';

// Playoff matches report while the top cut runs; the league deadline doesn't apply to them.
export const liveState = (
	m: { stage?: string },
	season: { status: string; deadline: string | null },
	now = new Date()
) =>
	m.stage === 'playoff'
		? { inPlay: season.status === 'topcut', closed: false }
		: { inPlay: season.status === 'play', closed: reportingClosed(season.deadline, now) };

// Everything a page needs to turn matches into cards, built once per request.
export function cardContext(
	season: CardSeason,
	people: Person[],
	viewerId: string | null,
	now = new Date(),
	cutRounds = 0
) {
	return {
		season,
		// Player id → weeks of their approved (On holiday) and revoked (Holiday revoked) holidays;
		// pages that show the tags spread seasonUnlocks(season)'s over this. Revoked only matters
		// where early matches show: the player and match pages.
		away: new Map() as WeekMap,
		revoked: new Map() as WeekMap,
		// Player id → equipped title, on the pages that show titles in match rows (titlesOf).
		titles: new Map() as Map<string, string>,
		viewerId,
		now,
		cutRounds,
		people: new Map(people.map((p) => [p.playerId, p])),
		dropped: droppedIds(people),
		week: currentWeek(season.startDate, now),
		closed: reportingClosed(season.deadline, now)
	};
}
export const earlyNote = (week: number) =>
	`Played early, hidden from everyone else until week ${week} is published`;

export type CardContext = ReturnType<typeof cardContext>;

export function matchCard(m: CardMatch, c: CardContext) {
	const { inPlay, closed } = liveState(m, c.season, c.now);
	const voided = isVoid(m, c.dropped);
	// Holiday mode: only the two players and organizers ever see a card before its week is published.
	const early = !isPublished(m, c.season.publishedRound);
	const walkover = m.walkoverId ? (c.people.get(m.walkoverId)?.displayName ?? 'Unknown') : null;
	const overdue = isOverdue(m, {
		roundsPerWeek: c.season.roundsPerWeek,
		week: c.week,
		inPlay: m.stage === 'playoff' ? false : inPlay,
		closed,
		voided
	});
	const status: Status = voided
		? 'void'
		: m.flaggedBy && !m.flagResolvedAt
			? 'flagged'
			: m.reportedBy || walkover
				? 'reported'
				: overdue
					? 'overdue'
					: 'scheduled';
	const person = (id: string) => c.people.get(id);
	const week = weekOf(m.round, c.season.roundsPerWeek);
	// Only while it still says something: the match is open and the player is in the league.
	// Holiday revoked says why a match is still open early, so it goes once the week is published.
	const holidayTag = (id: string) =>
		m.stage === 'playoff' || m.reportedBy || voided || person(id)?.former
			? null
			: c.away.get(id)?.has(week)
				? 'On holiday'
				: early && c.revoked.get(id)?.has(week)
					? 'Holiday revoked'
					: null;
	const side = (id: string, legend: string | null, games: number | null) => ({
		name: person(id)?.displayName ?? 'Unknown',
		avatar: person(id)?.avatar ?? null,
		former: !!person(id)?.former,
		legend,
		games,
		href: person(id)?.former ? null : `/seasons/${c.season.slug}/players/${id}`,
		tag: holidayTag(id),
		title: person(id)?.former ? null : (c.titles.get(id) ?? null),
		badge: null as Badge | null // set by withBadges
	});
	const mode = matchMode(m, {
		viewerId: c.viewerId,
		inPlay,
		closed,
		voided: voided || !!walkover
	});
	return {
		id: m.id,
		mine: m.p1Id === c.viewerId || m.p2Id === c.viewerId,
		status,
		ids: [m.p1Id, m.p2Id] as [string, string],
		// Which side the viewer is, for the "You" tag.
		you: (m.p1Id === c.viewerId ? 0 : m.p2Id === c.viewerId ? 1 : null) as 0 | 1 | null,
		// Group rounds are numbers ("R6"); a playoff match carries its short bracket name ("SF 2").
		round: m.stage === 'playoff' ? shortMatchName(m.round, m.slot ?? 0, c.cutRounds) : m.round,
		week,
		early,
		walkover,
		// Both players published, which they can only do once the match has a replay.
		replay: replaysPublic(m, c.season.publishedRound),
		props: {
			head:
				m.stage === 'playoff'
					? matchName(m.round, m.slot ?? 0, c.cutRounds)
					: `${m.group ? `${groupName(m.group)} · ` : ''}Round ${m.round}`,
			sides: [side(m.p1Id, m.p1Legend, m.p1Games), side(m.p2Id, m.p2Legend, m.p2Games)] as [
				ReturnType<typeof side>,
				ReturnType<typeof side>
			],
			dice: (m.diceWinnerId === m.p1Id ? 0 : m.diceWinnerId === m.p2Id ? 1 : null) as 0 | 1 | null,
			status,
			resolved: !!m.flagResolvedAt,
			note: voided
				? 'Void: a player dropped'
				: walkover
					? `Walkover · ${walkover} advances`
					: early
						? m.reportedBy
							? earlyNote(week)
							: 'Unlocked early'
						: m.reportedBy
							? `Reported by ${person(m.reportedBy)?.displayName ?? 'an organizer'}`
							: '',
			link: {
				href: `/seasons/${c.season.slug}/matches/${m.id}`,
				label: mode === 'report' ? 'Report' : 'View'
			}
		}
	};
}
export type Card = ReturnType<typeof matchCard>;

// The titles worn by a season's players, for cardContext's `titles`. Mastery titles need the list
// read with `seasonEntries(id, { cosmetics: true })`.
export const titlesOf = (people: (Equipped & { playerId: string; former: boolean })[]) =>
	new Map(
		people.flatMap((p) => {
			const t = p.former ? null : look(p).title;
			return t ? [[p.playerId, t] as const] : [];
		})
	);

// Top cut only: every other card and row keeps plain names.
export function withBadges(
	card: Card,
	badge: (id: string) => Badge | null,
	m: { p1Id: string; p2Id: string }
): Card {
	const [a, b] = card.props.sides;
	return {
		...card,
		props: {
			...card.props,
			sides: [
				{ ...a, badge: badge(m.p1Id) },
				{ ...b, badge: badge(m.p2Id) }
			]
		}
	};
}
