import { error, fail, redirect } from '@sveltejs/kit';
import { dateSpan } from '#lib/format.ts';
import { coversLabel, holidayWeeks, requestError, visibleTo } from '#lib/league/holiday.ts';
import { cutGap } from '#lib/league/cutGap.ts';
import { legendMatches, playerLegends } from '#lib/league/legendStats.ts';
import { look } from '#lib/league/cosmetics.ts';
import { playerStats, rankByRound } from '#lib/league/playerStats.ts';
import { isPublished, published } from '#lib/league/publish.ts';
import { leagueDate, reportingClosed } from '#lib/league/time.ts';
import { cardContext, matchCard, titlesOf } from '#lib/matchCard.ts';
import { careerAchievements, showcase } from '#lib/server/achievements.ts';
import { organizerAction, playerAction } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import {
	cancelHoliday,
	requestHoliday,
	seasonHolidays,
	seasonUnlocks
} from '#lib/server/holidays.ts';
import { playerMatches, publicMatches, seasonMatches } from '#lib/server/matches.ts';
import { erasePlayer } from '#lib/server/players.ts';
import { postToOrganizers } from '#lib/server/webhooks.ts';
import { cutEraseEmbed, dropEmbed, holidayEmbed } from '#lib/discord.ts';
import {
	groupStandings,
	playerSeasons,
	publicSeason,
	seasonEntries,
	seasonHistory,
	type Season
} from '#lib/server/seasons.ts';
import type { Actions, PageServerLoad } from './$types';

// What holiday rules need to know about the season; null without a start date, as weeks have no dates.
function calendar(season: Season) {
	if (!season.startDate) return null;
	return {
		startDate: season.startDate,
		roundsPerWeek: season.roundsPerWeek,
		maxRound: Math.max(0, ...seasonMatches(season.id).map((m) => m.round)),
		publishedRound: season.publishedRound,
		deadline: season.deadline,
		today: leagueDate(new Date())
	};
}
// A player gets a few tries a day; each one posts to the organizers.
const MAX_REQUESTS_A_DAY = 5;

export const load: PageServerLoad = ({ params, locals }) => {
	const season = publicSeason(params.slug, locals.user);
	const list = seasonEntries(season.id, { cosmetics: true });
	const player = list.find((e) => e.playerId === params.id) ?? error(404, 'Player not found');
	const hs = seasonHolidays(season.id);
	const { unlocked, away, revoked } = seasonUnlocks(season, hs);
	const ctx = {
		...cardContext(season, list, locals.user?.id ?? null),
		away,
		revoked,
		titles: titlesOf(list)
	};
	const theirs = playerMatches(season.id, player.playerId);
	const ms = published(theirs, season.publishedRound);
	const counted = legendMatches(ms, ctx.dropped);
	// Read once. The standings and the stats count the same matches: every round of the group,
	// unpublished ones masked as unplayed.
	const all = publicMatches(season);
	const standing = groupStandings(season, list, all).find((g) => g.group === player.group);
	const closed = reportingClosed(season.deadline, new Date());
	const group = list.filter((e) => e.group === player.group);
	const results = all
		.filter((m) => m.group === player.group)
		.map((m) => ({
			round: m.round,
			p1: m.p1Id,
			p2: m.p2Id,
			p1Games: m.p1Games,
			p2Games: m.p2Games,
			games: m.games,
			diceWinnerId: m.diceWinnerId
		}));
	const rank = standing?.rows.findIndex((r) => r.playerId === player.playerId) ?? -1;
	const isMe = locals.user?.id === player.playerId;
	const rows = standing?.rows ?? [];
	const cut = season.topCutSize ?? 0;
	const mine = hs.filter((h) => h.playerId === player.playerId);
	const cal = isMe && season.status === 'play' ? calendar(season) : null;
	const canRequest = !!cal && !player.dropped;
	// Matches a holiday unlocked before their week: only their two players see them.
	const viewer = locals.user?.id ?? null;
	const early = theirs.filter(
		(m) => !isPublished(m, season.publishedRound) && visibleTo(m, viewer, season, unlocked)
	);

	return {
		// What they earned across every season, best first: a strip that leads to the career page.
		showcase: player.former ? null : showcase(careerAchievements(db, player.playerId)),
		season,
		player,
		cosmetics: look(player),
		row: rank >= 0 ? standing!.rows[rank] : null,
		rank: rank + 1,
		// Everyone drawn into the group, dropped players included, as in the season history.
		groupSize: standing?.size ?? 0,
		cut,
		// Against the players who can qualify: erased ones are skipped, as when the cut is drawn.
		line: player.former
			? null
			: cutGap(
					rows.filter((r) => !r.former),
					player.playerId,
					cut
				),
		stats: playerStats(group, results, player.playerId, closed),
		// Place in the group after each round. Its last entry is the place in the standings.
		progress: rankByRound(group, results, player.playerId, closed),
		dice: {
			won: counted.filter((m) => m.diceWinnerId === player.playerId).length,
			of: counted.length
		},
		// Newest round first, which puts early-unlocked matches (all past the published round) on top.
		matches: [...early, ...ms].sort((a, b) => b.round - a.round).map((m) => matchCard(m, ctx)),
		legends: playerLegends(counted, player.playerId),
		history: seasonHistory(playerSeasons(player.playerId)),
		// Only the player sees their requests, and the reject reason.
		// Only while they matter: in play, until the last day away.
		holidays: cal
			? mine
					.filter((h) => h.status !== 'cancelled' && h.to >= cal.today)
					.reverse()
					.map((h) => ({
						id: h.id,
						status: h.status,
						away: dateSpan(h.from, h.to),
						covers: coversLabel(holidayWeeks(h, cal), cal.roundsPerWeek, cal.maxRound),
						reason: h.status === 'rejected' ? h.reason : null
					}))
			: [],
		// The head badge, while this week is one of their approved holiday's weeks.
		away:
			away.get(player.playerId)?.has(ctx.week) && !player.dropped && !player.former
				? mine
						.filter(
							(h) =>
								h.status === 'approved' &&
								holidayWeeks(h, { startDate: season.startDate! }).includes(ctx.week)
						)
						.map((h) => dateSpan(h.from, h.to))
						.join(', ')
				: null,
		canRequest,
		// For the dialog's live "Covers …" line; the action re-checks everything.
		calendar: canRequest
			? { ...cal, own: mine.map(({ from, to, status }) => ({ from, to, status })) }
			: null,
		// Shows the control only; the action re-checks the role with Discord.
		canErase: !!locals.user?.isOrganizer && !player.former
	};
};

export const actions: Actions = {
	requestHoliday: async (event) => {
		const user = playerAction(event);
		const form = await event.request.formData();
		const season = publicSeason(event.params.slug, user);
		if (event.params.id !== user.id) error(403, 'Only you can ask for your holiday.');
		if (season.status !== 'play')
			return fail(409, { holidayError: 'Holidays are only for the weeks of play.' });
		const entry = seasonEntries(season.id).find((e) => e.playerId === user.id);
		if (!entry) error(403, "You're not in this season.");
		if (entry.dropped)
			return fail(409, {
				holidayError: 'You dropped from this season, so there’s nothing to unlock.'
			});
		const r = { from: String(form.get('from') ?? ''), to: String(form.get('to') ?? '') };
		const cal = calendar(season);
		if (!cal) return fail(409, { holidayError: 'This season has no start date yet.' });
		const own = seasonHolidays(season.id).filter((h) => h.playerId === user.id);
		const problem = requestError(r, cal, own);
		if (problem) return fail(400, { holidayError: problem });
		if (own.filter((h) => leagueDate(h.createdAt) === cal.today).length >= MAX_REQUESTS_A_DAY)
			return fail(429, { holidayError: 'That’s enough requests for today. Try again tomorrow.' });
		requestHoliday(season.id, user.id, r);
		postToOrganizers(
			holidayEmbed({
				player: user.displayName,
				dates: dateSpan(r.from, r.to),
				covers: coversLabel(holidayWeeks(r, cal), cal.roundsPerWeek, cal.maxRound),
				where: season.name,
				url: `${event.url.origin}/seasons/${season.slug}/admin/season#holidays`
			})
		);
		return {
			message: `Holiday requested for ${dateSpan(r.from, r.to)}. An organizer will look at it.`
		};
	},

	cancelHoliday: async (event) => {
		const user = playerAction(event);
		const id = Number((await event.request.formData()).get('id'));
		const season = publicSeason(event.params.slug, user);
		if (!cancelHoliday(season.id, id, user.id))
			return fail(409, { message: 'That request is no longer pending.' });
		return { message: 'Request withdrawn.' };
	},

	erase: async (event) => {
		const user = await organizerAction(event);
		const season = publicSeason(event.params.slug, user);
		const player = seasonEntries(season.id).find((e) => e.playerId === event.params.id);
		if (!player) error(404, 'Player not found');
		if (player.former) return fail(409, { message: 'This player is already erased.' });
		const typed = String((await event.request.formData()).get('confirm') ?? '').trim();
		if (typed !== player.displayName)
			return fail(400, { message: "Type the player's name to confirm." });
		const { name, dropped, walkovers } = erasePlayer(player.playerId, user.id);
		// Same notice as a normal drop, under the new name only.
		for (const s of dropped)
			postToOrganizers(
				dropEmbed({
					player: name,
					by: user.displayName,
					where: s.name,
					url: `${event.url.origin}/seasons/${s.slug}/players/${player.playerId}`,
					erased: true
				})
			);
		for (const s of walkovers)
			postToOrganizers(
				cutEraseEmbed({
					player: name,
					by: user.displayName,
					where: s.name,
					url: `${event.url.origin}/seasons/${s.slug}/admin/top-cut`
				})
			);
		// Before groups are locked, erasing takes them off the season, so this page is gone.
		if (season.status === 'signup' || season.status === 'groups')
			redirect(303, `/seasons/${season.slug}/admin/players`);
		return { message: `Player erased. Their results now show as ${name}.` };
	}
};
