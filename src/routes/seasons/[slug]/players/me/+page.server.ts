import { redirect } from '@sveltejs/kit';
import { publicSeason, seasonEntries } from '#lib/server/seasons.ts';
import type { PageServerLoad } from './$types';

// The season's "me" link: the viewer's own page in it, or the season page if they aren't in it.
// Logged out goes to login before the slug is looked at, so a draft's slug isn't revealed.
export const load: PageServerLoad = ({ params, locals, url }) => {
	const back = encodeURIComponent(url.pathname + url.search);
	if (!locals.user) redirect(303, `/auth/login?returnTo=${back}`);
	const { id } = locals.user;
	const season = publicSeason(params.slug, locals.user);
	const base = `/seasons/${season.slug}`;
	redirect(
		303,
		seasonEntries(season.id).some((e) => e.playerId === id)
			? `${base}/players/${id}${url.search}`
			: base
	);
};
