// "Ping in Discord": copies a mention and opens the scheduling channel, for logged-in members only.
import { expect, test, type Page } from '@playwright/test';
import { markErased, removeSeason, seedSeason } from './db.ts';
import { SEASONS, as, player } from './fixtures.ts';

const CHANNEL = 'https://discord.com/channels/e2e/e2e-channel';
const slug = SEASONS.ping;
const ping = (page: Page) => page.getByRole('link', { name: 'Ping in Discord' });
const seasonPage = (n: number) => `/seasons/${slug}/players/${player('ping', n)}`;
const careerPage = (n: number) => `/players/${player('ping', n)}`;
let match: number;

test.beforeAll(() => {
	// Round 1: 1 v 2 (watched by 3), 3 v 4. Player 4 is erased.
	[match] = seedSeason('ping', { publishedRound: 1 });
	markErased(player('ping', 4));
});
test.afterAll(() => removeSeason('ping'));

test('a player pings their opponent from the match page: copied, and the channel opens', async ({
	browser
}) => {
	const context = await browser.newContext(as(player('ping', 1)));
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await context.route('https://discord.com/**', (r) => r.fulfill({ body: 'Discord' }));
	const page = await context.newPage();
	await page.goto(`/seasons/${slug}/matches/${match}`);
	await expect(ping(page)).toHaveAttribute('href', CHANNEL);
	await expect(ping(page)).toHaveAttribute('target', '_blank');
	await expect(ping(page)).toHaveAccessibleDescription('Copies a message, paste it in the channel');
	const [popup] = await Promise.all([page.waitForEvent('popup'), ping(page).click()]);
	expect(popup.url()).toBe(CHANNEL);
	// The e2e seed gives each player their own id as Discord id.
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		`<@${player('ping', 2)}> yo, when gaem? `
	);
	await context.close();
});

test.describe('logged in', () => {
	test.use(as(player('ping', 1)));

	test("another player's season and career pages have it", async ({ page }) => {
		for (const url of [seasonPage(2), careerPage(2)]) {
			await page.goto(url);
			await expect(ping(page)).toHaveAttribute('href', CHANNEL);
		}
	});

	test('your own pages and an erased player have none', async ({ page }) => {
		for (const url of [seasonPage(1), careerPage(1), seasonPage(4), careerPage(4)]) {
			await page.goto(url);
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await expect(ping(page)).toHaveCount(0);
		}
	});
});

test.describe('a spectator', () => {
	test.use(as(player('ping', 3)));

	test("sees none on someone else's match", async ({ page }) => {
		await page.goto(`/seasons/${slug}/matches/${match}`);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(ping(page)).toHaveCount(0);
	});
});

test('logged out, there is none', async ({ page }) => {
	for (const url of [`/seasons/${slug}/matches/${match}`, seasonPage(2), careerPage(2)]) {
		await page.goto(url);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(ping(page)).toHaveCount(0);
	}
});
