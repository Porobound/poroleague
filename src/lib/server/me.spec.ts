import { isHttpError, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { load as careerMe } from '../../routes/players/me/+page.server.ts';
import { load as seasonMe } from '../../routes/seasons/[slug]/players/me/+page.server.ts';
import { GET as loginGET } from '../../routes/auth/login/+server.ts';
import { deleteSeason, getSeason } from '#lib/server/seasons.ts';
import { seedEntries, seedPlayers, seedSeason } from '#lib/server/test/seed.ts';

type User = NonNullable<App.Locals['user']>;
const as = (id: string, isOrganizer = false): User => ({
	id,
	displayName: id,
	avatar: null,
	isOrganizer
});

// Where a load sends the viewer: a redirect's location, or 404.
async function goes(f: () => unknown) {
	try {
		await f();
	} catch (e) {
		if (isRedirect(e)) return e.location;
		if (isHttpError(e)) return e.status;
		throw e;
	}
	throw new Error('expected a redirect');
}
const event = (path: string, user: User | null, params: Record<string, string> = {}) =>
	({ params, locals: { user, session: null }, url: new URL(`http://localhost${path}`) }) as never;
const career = (path: string, user: User | null) => goes(() => careerMe(event(path, user)));
const season = (slug: string, user: User | null, query = '') =>
	goes(() => seasonMe(event(`/seasons/${slug}/players/me${query}`, user, { slug })));

beforeEach(() => {
	seedPlayers(3);
	const s = seedSeason({ status: 'play', publishedRound: 1 });
	seedEntries(s.id, ['p1', 'p2'], 1);
	const draft = seedSeason({ slug: 'd', status: 'draft' });
	seedEntries(draft.id, ['p1'], 1);
});

describe('/players/me', () => {
	it('sends a player to their career page, query kept', async () => {
		expect(await career('/players/me', as('p1'))).toBe('/players/p1');
		expect(await career('/players/me?tab=mastery&sort=name', as('p1'))).toBe(
			'/players/p1?tab=mastery&sort=name'
		);
	});

	it('sends the logged out to login, coming back to this link', async () => {
		expect(await career('/players/me?tab=mastery', null)).toBe(
			'/auth/login?returnTo=%2Fplayers%2Fme%3Ftab%3Dmastery'
		);
	});

	it('sends a player without a career page home', async () => {
		expect(await career('/players/me', as('p3'))).toBe('/');
	});
});

describe('/seasons/[slug]/players/me', () => {
	it('sends a player to their page in the season, query kept', async () => {
		expect(await season('s1', as('p2'), '?x=1')).toBe('/seasons/s1/players/p2?x=1');
	});

	it('sends a player not in the season to the season page', async () => {
		expect(await season('s1', as('p3'), '?x=1')).toBe('/seasons/s1');
	});

	it('sends the logged out to login for any slug, so none is revealed', async () => {
		expect(await season('s1', null)).toBe('/auth/login?returnTo=%2Fseasons%2Fs1%2Fplayers%2Fme');
		expect(await season('d', null)).toBe('/auth/login?returnTo=%2Fseasons%2Fd%2Fplayers%2Fme');
		expect(await season('nope', null)).toBe(
			'/auth/login?returnTo=%2Fseasons%2Fnope%2Fplayers%2Fme'
		);
	});

	it('a draft or deleted season is a 404, like a slug that never existed', async () => {
		for (const user of [as('p1'), as('org', true)]) {
			expect(await season('d', user)).toBe(404);
			expect(await season('nope', user)).toBe(404);
		}
		deleteSeason(getSeason('s1', null), 'p3');
		expect(await season('s1', as('p1'))).toBe(404);
	});
});

describe('login return path', () => {
	const stored = async (returnTo: string) => {
		const set = new Map<string, string>();
		const cookies = { set: (k: string, v: string) => set.set(k, v) };
		const url = new URL(`http://localhost/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
		await goes(() => loginGET({ url, cookies } as never));
		return set.get('return_to');
	};

	it('keeps a me link with its query', async () => {
		expect(await stored('/players/me?tab=mastery')).toBe('/players/me?tab=mastery');
	});

	it('refuses a path off the site', async () => {
		for (const bad of [
			'//evil.example/players/me',
			'https://evil.example/players/me',
			'/\\evil.example',
			'javascript:alert(1)',
			'players/me'
		])
			expect(await stored(bad)).toBe('/');
	});
});
