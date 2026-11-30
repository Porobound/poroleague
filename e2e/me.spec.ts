// The shareable "me" links: each viewer lands on their own page.
import { expect, test } from '@playwright/test';
import { removeSeason, seedSeason } from './db.ts';
import { SEASONS, as, player, playerName } from './fixtures.ts';

const slug = SEASONS.me;

test.beforeAll(() => seedSeason('me', { publishedRound: 1 }));
test.afterAll(() => removeSeason('me'));

test.describe('logged in', () => {
	test.use(as(player('me', 2)));

	test('the career link opens their career page, tab kept', async ({ page }) => {
		await page.goto('/players/me?tab=mastery');
		await expect(page).toHaveURL(`/players/${player('me', 2)}?tab=mastery`);
		await expect(page.getByRole('heading', { level: 1, name: playerName('me', 2) })).toBeVisible();
	});

	test('the season link opens their page in that season', async ({ page }) => {
		await page.goto(`/seasons/${slug}/players/me`);
		await expect(page).toHaveURL(`/seasons/${slug}/players/${player('me', 2)}`);
		await expect(page.getByRole('heading', { level: 1, name: playerName('me', 2) })).toBeVisible();
	});
});

test('logged out, both links go to login and come back to the link', async ({ request }) => {
	for (const path of ['/players/me?tab=mastery', `/seasons/${slug}/players/me`]) {
		const res = await request.get(path, { maxRedirects: 0 });
		expect(res.status()).toBe(303);
		expect(res.headers().location).toBe(`/auth/login?returnTo=${encodeURIComponent(path)}`);
	}
});
