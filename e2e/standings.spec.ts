import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { removeSeason, seedResult, seedSeason } from './db.ts';
import { SEASONS, playerName } from './fixtures.ts';

test.beforeAll(() => {
	const [first] = seedSeason('standings', { publishedRound: 1 });
	seedResult(first, 2, 0);
});
test.afterAll(() => removeSeason('standings'));

test('W/D/L come before M and zeros are muted', async ({ page }) => {
	await page.goto(`/seasons/${SEASONS.standings}`);
	const table = page.getByRole('table');
	await expect(table.getByRole('columnheader')).toHaveText([
		'#',
		'Player',
		'W',
		'D',
		'L',
		'M',
		'GW%',
		'Pts'
	]);

	const cells = table
		.getByRole('row')
		.filter({ hasText: playerName('standings', 1) })
		.getByRole('cell');
	const [w, d, pts] = [cells.nth(2), cells.nth(3), cells.last()];
	await expect(w).toHaveText('1');
	await expect(d).toHaveText('0');
	const color = (cell: typeof w) => cell.evaluate((el) => getComputedStyle(el).color);
	expect(await color(d)).not.toBe(await color(w));
	expect(await color(w)).toBe(await color(pts));
});

const headers = (page: Page) => page.getByRole('table').getByRole('columnheader');
const order = (context: BrowserContext, value: string, url: string) =>
	context.addCookies([{ name: 'standings-cols', value, url }]);

test('a viewer reorders the columns and the server keeps the order', async ({ page }) => {
	await page.goto(`/seasons/${SEASONS.standings}`);
	await page.getByRole('button', { name: 'Columns' }).click();
	const left = page.getByRole('button', { name: 'Move Matches played left' });
	for (let i = 0; i < 3; i++) await left.click();
	await expect(headers(page)).toHaveText(['#', 'Player', 'M', 'W', 'D', 'L', 'GW%', 'Pts']);
	// At the left end its other button takes the focus.
	await expect(left).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Move Matches played right' })).toBeFocused();
	await page.getByRole('button', { name: 'Move Points left' }).click();
	const cells = page
		.getByRole('row')
		.filter({ hasText: playerName('standings', 1) })
		.getByRole('cell');
	await expect(cells.nth(6)).toHaveText('3');

	// Rendered by the server: the reload's HTML already has the order, before any script runs.
	const res = await page.reload();
	const html = await res!.text();
	const at = (name: string) => html.indexOf(`<abbr title="${name}">`);
	expect(at('Matches played')).toBeGreaterThan(-1);
	expect(at('Matches played')).toBeLessThan(at('Wins'));
	expect(at('Points')).toBeLessThan(at('Game-win %'));
	await expect(headers(page)).toHaveText(['#', 'Player', 'M', 'W', 'D', 'L', 'Pts', 'GW%']);
});

test('a cookie that is not an order of the columns is ignored', async ({ page, baseURL }) => {
	await order(page.context(), 'm.m.w.d.l.gw', baseURL!);
	await page.goto(`/seasons/${SEASONS.standings}`);
	await expect(headers(page)).toHaveText(['#', 'Player', 'W', 'D', 'L', 'M', 'GW%', 'Pts']);
});

test.describe('phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('W, D and L stay hidden wherever they were moved', async ({ page, baseURL }) => {
		await order(page.context(), 'w.pts.d.m.gw.l', baseURL!);
		await page.goto(`/seasons/${SEASONS.standings}`);
		await expect(headers(page)).toHaveText(['#', 'Player', 'Pts', 'M', 'GW%']);
		await page.getByRole('button', { name: 'Columns' }).click();
		await expect(page.getByRole('button', { name: 'Move Losses left' })).toBeVisible();
		const wide = await page.evaluate(
			() => document.documentElement.scrollWidth > document.documentElement.clientWidth
		);
		expect(wide).toBe(false);
	});
});
