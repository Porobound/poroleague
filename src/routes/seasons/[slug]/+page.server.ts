import { error, fail } from '@sveltejs/kit';
import { isUnlocked } from '#lib/league/holiday.ts';
import { isPublished, published, weeksAhead } from '#lib/league/publish.ts';
import { addDays, weekOf } from '#lib/league/time.ts';
import { cardContext, matchCard, titlesOf } from '#lib/matchCard.ts';
import { currentRole, playerAction } from '#lib/server/auth.ts';
import { seasonUnlocks } from '#lib/server/holidays.ts';
import { playerMatches } from '#lib/server/matches.ts';
import {
	addEntry,
	getSeason,
	groupStandings,
	removeEntry,
	seasonEntries,
	seasonProgress
} from '#lib/server/seasons.ts';
import { hasSchedule } from '#lib/season.ts';
import { COLUMNS_COOKIE, parseColumns } from '#lib/standingsColumns.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { params, locals, cookies } = event;
	const season = getSeason(params.slug, locals.user);
	// getSeason only trusts the session flag; drafts also need the role re-checked with Discord.
	if (season.status === 'draft' && !(await currentRole(event))) error(404, 'Season not found');
	const list = seasonEntries(season.id, { cosmetics: true });
	const scheduled = hasSchedule(season.status);
	const groups = scheduled ? groupStandings(season, list) : [];
	const me = list.find((e) => e.playerId === locals.user?.id);
	// Only a signed-up player gets match rows here, so only they need the holidays read.
	const marks = me && scheduled ? seasonUnlocks(season) : null;
	const titles = titlesOf(list);
	const ctx = {
		...cardContext(season, list, locals.user?.id ?? null),
		...(marks && { away: marks.away }),
		titles
	};
	const { closed, weeks, rounds, phases, cut, cutRound } = seasonProgress(season, groups);
	const viewer = locals.user?.id ?? null;
	const myCut = cut?.rounds
		.flat()
		.find((x) => x.match && !x.winner && viewer && (x.p1 === viewer || x.p2 === viewer));
	// Week w runs from the start date + 7(w-1) days for 7 days, but never past the deadline.
	const weekEnd =
		season.startDate && ctx.week >= 1 ? addDays(season.startDate, ctx.week * 7 - 1) : null;
	const weekEnds =
		weekEnd && season.deadline && season.deadline < weekEnd ? season.deadline : weekEnd;
	const all = me && scheduled ? playerMatches(season.id, me.playerId) : [];
	const mine = published(all, season.publishedRound);
	// A holiday (theirs or the opponent's) opened these before their week; the player page lists them.
	const unlocked = marks?.unlocked;
	// A group's last round; a smaller group runs out of rounds before the bigger one.
	const myRounds = groups.find((g) => g.group === me?.group)?.rounds ?? 0;
	const signedUp = !!locals.user && list.some((e) => e.playerId === locals.user!.id);
	const rpw = season.roundsPerWeek;
	const cards = signedUp && scheduled ? mine.map((m) => ({ m, card: matchCard(m, ctx) })) : [];
	// Odd groups give someone a bye each round; say so, or a missing match looks like a bug.
	const byes = (first: number, last: number) =>
		Array.from({ length: last - first + 1 }, (_, i) => first + i).filter(
			(r) => r <= myRounds && r <= season.publishedRound && !mine.some((m) => m.round === r)
		);
	const ahead =
		season.status === 'play' && !closed && season.startDate
			? weeksAhead(season.publishedRound, rpw, ctx.week)
			: null;
	return {
		season,
		entries: list,
		groups,
		// Read here, so the first HTML already has the viewer's column order.
		columns: parseColumns(cookies.get(COLUMNS_COOKIE)),
		// Ties only need an organizer once results are in; mid-season they sort themselves out.
		showTies: season.status === 'finished' || season.status === 'topcut' || closed,
		topCut: cut?.published
			? {
					round: cutRound,
					champion: cut.champion
						? (list.find((e) => e.playerId === cut.champion)?.displayName ?? null)
						: null,
					myMatch: myCut?.match
						? matchCard(myCut.match, {
								...cardContext(season, list, viewer, new Date(), cut.rounds.length),
								titles
							})
						: null
				}
			: null,
		closed,
		week: ctx.week,
		weeks,
		rounds,
		weekEnds,
		phases,
		signedUp,
		unlockedEarly: unlocked
			? all.filter((m) => !m.reportedBy && isUnlocked(m, season, unlocked)).length
			: 0,
		// Full for anyone not already in; they keep their spot and can withdraw.
		full: season.status === 'signup' && list.length >= season.maxPlayers && !signedUp,
		// This week's matches plus anything overdue; the full list lives on the player page.
		myByes: rounds ? byes(rounds[0], rounds[1]) : [],
		// This week has rounds players can't see yet.
		pending: !!rounds && rounds[1] > season.publishedRound,
		myWeek: cards
			.filter(({ m, card }) => card.status === 'overdue' || weekOf(m.round, rpw) === ctx.week)
			.map(({ card }) => card),
		// Published early: visible and reportable now, but overdue and the week's date stay on the calendar.
		ahead: ahead && {
			weeks: ahead,
			starts: addDays(season.startDate!, (ahead[0] - 1) * 7),
			matches: cards.filter(({ m }) => weekOf(m.round, rpw) >= ahead[0]).map(({ card }) => card),
			byes: byes(ctx.week * rpw + 1, season.publishedRound)
		}
	};
};

export const actions: Actions = {
	join: async (event) => {
		const user = playerAction(event);
		const season = getSeason(event.params.slug, user);
		if (season.status !== 'signup') return fail(409, { message: 'Signup is closed.' });
		const list = seasonEntries(season.id);
		if (list.length >= season.maxPlayers && !list.some((e) => e.playerId === user.id))
			return fail(409, { message: 'Season is full.' });
		addEntry(season.id, user.id);
		return { message: "You're in. See you in the groups." };
	},

	withdraw: async (event) => {
		const user = playerAction(event);
		const season = getSeason(event.params.slug, user);
		if (season.status !== 'signup')
			return fail(409, {
				message: 'Signup is closed, so you can no longer withdraw. Ask an organizer.'
			});
		removeEntry(season.id, user.id);
		return { message: `You withdrew from ${season.name}.` };
	}
};
