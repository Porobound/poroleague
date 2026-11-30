import { error, fail, redirect } from '@sveltejs/kit';
import { ACHIEVEMENTS, achievementById } from '#lib/league/achievements.ts';
import { choices, look, picks, SLOTS } from '#lib/league/cosmetics.ts';
import { legendMatches, playerLegends } from '#lib/league/legendStats.ts';
import { careerAchievements } from '#lib/server/achievements.ts';
import { playerAction } from '#lib/server/auth.ts';
import { equip, ownedAchievements, ranksOf, withMastery } from '#lib/server/cosmetics.ts';
import { db } from '#lib/server/db/index.ts';
import { playerSeasons, seasonHistory } from '#lib/server/seasons.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals, url }) => {
	const list = playerSeasons(params.id);
	if (!list.length) error(404, 'Player not found');
	const rows = list.flatMap((s) => (s.row ? [s.row] : []));
	const sum = (k: 'played' | 'wins' | 'draws' | 'losses' | 'gameWins' | 'gameLosses') =>
		rows.reduce((n, r) => n + r[k], 0);
	const counted = list.flatMap((s) => legendMatches(s.matches, s.dropped));
	const games = sum('gameWins') + sum('gameLosses');
	const [me] = withMastery([list[0].me]);
	const achievements = careerAchievements(db, params.id);
	// Only the owner gets the Customize panel, over what they earned and the legends they hold a
	// rank in.
	const owned = locals.user?.id === params.id ? ownedAchievements(params.id) : null;
	const c = owned && choices(owned, ranksOf(params.id), picks(me));
	return {
		player: me,
		cosmetics: look(me),
		plain: !!locals.plain,
		customize: c && {
			// ?customize links straight to the open panel.
			open: url.searchParams.has('customize'),
			choices: c,
			equipped: picks(me),
			left: ACHIEVEMENTS.filter((a) => !owned!.has(a.id)).length
		},
		first: list.at(-1)!.season.name,
		totals: {
			played: sum('played'),
			wdl: `${sum('wins')}–${sum('draws')}–${sum('losses')}`,
			gwp: games ? sum('gameWins') / games : null
		},
		dice: {
			won: counted.filter((m) => m.diceWinnerId === params.id).length,
			of: counted.length
		},
		history: seasonHistory(list),
		legends: playerLegends(counted, params.id),
		achievements,
		// The list's tab, filter, sort and page, all as links: it works without JavaScript.
		tab:
			url.searchParams.get('tab') === 'mastery' ? ('mastery' as const) : ('achievements' as const),
		show:
			(['earned', 'locked'] as const).find((s) => s === url.searchParams.get('show')) ??
			('all' as const),
		sort: url.searchParams.get('sort') === 'name' ? ('name' as const) : ('played' as const),
		page: Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1)
	};
};

export const actions: Actions = {
	// Anyone, logged in or not, chooses whether they see cosmetics at all. Read in hooks.server.ts.
	// The form names the state it wants, so a stale page or a double submit can't flip it back.
	cosmetics: async ({ cookies, request, url }) => {
		const value = (await request.formData()).get('value');
		if (value !== 'on' && value !== 'off') return fail(400);
		if (value === 'on') cookies.delete('cosmetics', { path: '/' });
		else
			cookies.set('cosmetics', 'off', {
				path: '/',
				maxAge: 60 * 60 * 24 * 365,
				sameSite: 'lax',
				httpOnly: true
			});
		// Back to the same view: ?customize, the tab, sort and page survive, the action key doesn't.
		const q = new URLSearchParams(url.search);
		for (const k of [...q.keys()]) if (k.startsWith('/')) q.delete(k);
		redirect(303, url.pathname + (q.size ? `?${q}` : ''));
	},
	// The owner equips earned achievements and ranked legends. Not a result change: no audit row.
	customize: async (event) => {
		const user = playerAction(event);
		if (user.id !== event.params.id)
			return fail(403, { customizeError: 'You can only customize your own profile.' });
		const form = await event.request.formData();
		// A field the form didn't send leaves its slot alone; an empty one means None.
		const given = SLOTS.filter((k) => form.has(k));
		const bad = equip(
			user.id,
			Object.fromEntries(given.map((k) => [k, String(form.get(k)) || null]))
		);
		const a = bad === 'title' && achievementById.get(String(form.get('title')));
		if (a && !a.title) return fail(400, { customizeError: 'That achievement gives no title.' });
		if (bad) return fail(400, { customizeError: `You can’t wear that ${bad} yet.` });
		return {
			message:
				'Profile updated. Your title shows in standings and match rows, your badge in standings and the bracket.'
		};
	}
};
