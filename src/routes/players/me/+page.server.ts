import { redirect } from '@sveltejs/kit';
import { playerSeasons } from '#lib/server/seasons.ts';
import type { PageServerLoad } from './$types';

// A link to share: whoever opens it lands on their own career page, after logging in if needed.
// The query string goes along; the browser keeps the #fragment by itself.
export const load: PageServerLoad = ({ locals, url }) => {
	const back = encodeURIComponent(url.pathname + url.search);
	if (!locals.user) redirect(303, `/auth/login?returnTo=${back}`);
	const { id } = locals.user;
	// Logged in but never in a public season: there is no career page yet.
	redirect(303, playerSeasons(id).length ? `/players/${id}${url.search}` : '/');
};
