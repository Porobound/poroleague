// The season page with the standings columns in a viewer's own order and the Columns list open.
import { test } from '@playwright/test';
import { freezeTimes, removeSeason, seedResult, seedSeason } from '../e2e/db.ts';
import { SEASONS } from '../e2e/fixtures.ts';
import { NOW, day } from './now.ts';
import { shot } from './shot.ts';

test.afterAll(() => removeSeason('shotsColumns'));

// Top 2 of 4 advance; one round played, so the cut line shows in the moved order.
test('standings columns in a chosen order', async ({ browser, baseURL }) => {
	const [m12, m34] = seedSeason('shotsColumns', {
		publishedRound: 1,
		startDate: day(-3),
		deadline: day(30),
		topCut: 2
	});
	seedResult(m12, 2, 0);
	seedResult(m34, 2, 1);
	freezeTimes(NOW);
	await shot(
		browser,
		'visitor-season-columns',
		`/seasons/${SEASONS.shotsColumns}`,
		undefined,
		async (page) => {
			await page
				.context()
				.addCookies([{ name: 'standings-cols', value: 'm.w.d.l.gw.pts', url: baseURL! }]);
			await page.reload({ waitUntil: 'networkidle' });
			await page.getByRole('button', { name: 'Columns' }).click();
		}
	);
});
