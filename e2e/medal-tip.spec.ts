import { expect, test } from '@playwright/test';
import { removeSeason, seedAchievements, seedSeason } from './db.ts';
import { SEASONS, as, player } from './fixtures.ts';

const slug = SEASONS.medalTip;
const me = player('medalTip', 1);

test.beforeAll(() => {
	seedSeason('medalTip', { publishedRound: 1 });
	seedAchievements(me, ['first-blood', 'dice-bronze']);
});
test.afterAll(() => removeSeason('medalTip'));
test.use(as(me));

const requirement = 'Win the first game of a match.';

test('a medal tooltip opened by keyboard focus closes on Escape and on Enter', async ({ page }) => {
	await page.goto(`/seasons/${slug}/players/${me}`);
	const strip = page.getByRole('region', { name: 'Achievements and mastery' });
	const medal = strip.getByRole('button', { name: /^Achievement: First Blood\./ });
	const tip = page.getByText(requirement);

	await strip.getByRole('link', { name: 'Achievements' }).focus();
	for (let i = 0; i < 3 && !(await medal.evaluate((b) => b === document.activeElement)); i++)
		await page.keyboard.press('Tab');
	await expect(medal).toBeFocused();
	await expect(tip).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(tip).toBeHidden();

	await page.keyboard.press('Enter');
	await expect(tip).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(tip).toBeHidden();
	// The tip is not a widget the button controls.
	await expect(medal).not.toHaveAttribute('aria-expanded');
});

test('a medal tooltip opened by a click closes on a second click', async ({ page }) => {
	await page.goto(`/seasons/${slug}/players/${me}`);
	const medal = page.getByRole('button', { name: /^Achievement: First Blood\./ });
	const tip = page.getByText(requirement);
	await medal.click();
	await expect(tip).toBeVisible();
	await medal.click();
	await expect(tip).toBeHidden();
	await page.mouse.move(0, 0);
	await medal.hover();
	await expect(tip).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(tip).toBeHidden();
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

	test('a tap opens the medal tooltip and a second tap closes it', async ({ page }) => {
		await page.goto(`/seasons/${slug}/players/${me}`);
		const medal = page.getByRole('button', { name: /^Achievement: First Blood\./ });
		const tip = page.getByText(requirement);
		await medal.tap();
		await expect(tip).toBeVisible();
		await medal.tap();
		await expect(tip).toBeHidden();
	});

	// Safari doesn't focus a button on a tap, so no blur closes the tip. Chromium does: cancelling
	// mousedown keeps the focus off the medal here, as in Safari.
	test('a tap elsewhere or on another medal closes the tip, without a blur', async ({ page }) => {
		await page.goto(`/seasons/${slug}/players/${me}`);
		const strip = page.getByRole('region', { name: 'Achievements and mastery' });
		const medal = strip.getByRole('button', { name: /^Achievement: First Blood\./ });
		const other = strip.getByRole('button', { name: /^Achievement: (?!First Blood)/ });
		const tip = page.getByText(requirement);
		for (const m of [medal, other])
			await m.evaluate((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));

		await medal.tap();
		await expect(tip).toBeVisible();
		await expect(medal).not.toBeFocused();
		await page.getByRole('heading', { level: 1 }).tap();
		await expect(tip).toBeHidden();

		await medal.tap();
		await expect(tip).toBeVisible();
		await other.tap();
		await expect(tip).toBeHidden();
	});
});
