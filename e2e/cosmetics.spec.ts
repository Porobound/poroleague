import { expect, test } from '@playwright/test';
import { removeSeason, seedAchievements, seedResult, seedSeason } from './db.ts';
import { PORT, SEASONS, as, player, playerName } from './fixtures.ts';

const slug = SEASONS.cosmetics;
const me = player('cosmetics', 1);
const name = playerName('cosmetics', 1);

let ids: number[] = [];
test.beforeAll(() => {
	ids = seedSeason('cosmetics', { publishedRound: 3 });
	seedAchievements(me, ['first-blood', 'dice-bronze']);
	// Three matches as Jinx: bronze mastery. Match ids are in schedule order; 0, 2, 4 are player 1's.
	for (const i of [0, 2, 4]) seedResult(ids[i], 2, 0, { legends: ['Jinx', 'Ahri'] });
});
test.afterAll(() => removeSeason('cosmetics'));

test('the owner equips a title and badge, sees them on both pages, and clears one', async ({
	browser
}) => {
	const page = await browser.newPage(as(me));
	await page.goto(`/players/${me}`);
	await page.getByText('Customize profile', { exact: true }).click();
	const form = page.getByRole('form', { name: 'Customize your profile' });
	const pick = async (field: string, option: string) => {
		await form.getByRole('button', { name: new RegExp(`^${field} `) }).click();
		await form.getByRole('option', { name: option, exact: true }).click();
	};
	// Only what was earned is on offer, legends after the achievements; First Blood gives no title.
	await form.getByRole('button', { name: /^Title / }).click();
	await expect(form.getByRole('option')).toHaveText([/None/, /Lucky Roller/, /Bronze Jinx/]);
	await form.getByRole('option', { name: 'Lucky Roller', exact: true }).click();
	// Closing the list, by a pick or by Escape, hands focus back to its button.
	const titleBtn = form.getByRole('button', { name: /^Title / });
	await expect(titleBtn).toBeFocused();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Escape');
	await expect(form.getByRole('option')).toHaveCount(0);
	await expect(titleBtn).toBeFocused();
	await pick('Badge', 'First Blood');
	await expect(form.getByRole('img', { name: /^Badge: First Blood/ })).toBeVisible(); // live preview
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').first()).toContainText('Profile updated');

	for (const path of [`/players/${me}`, `/seasons/${slug}/players/${me}`]) {
		await page.goto(path);
		const head = page.getByRole('region', { name });
		await expect(head.getByText(/^Lucky Roller · /)).toBeVisible();
		// The badge explains itself on focus or tap.
		await head
			.getByRole('button', { name: 'Badge: First Blood. Win the first game of a match.' })
			.click();
		const tip = page.getByText('Win the first game of a match.');
		await expect(tip.last()).toBeVisible(); // the tooltip, on <body>
		// Escape closes it.
		const open = await tip.count();
		await page.keyboard.press('Escape');
		await expect(tip).toHaveCount(open - 1);
	}

	await page.goto(`/players/${me}`);
	await page.getByText('Customize profile', { exact: true }).click();
	await pick('Title', 'None');
	await form.getByRole('button', { name: 'Save' }).click();
	const head = page.getByRole('region', { name });
	await expect(head.getByText(/^Lucky Roller · /)).toHaveCount(0);
	await expect(head.getByRole('button', { name: /^Badge: First Blood/ })).toBeVisible();
});

test('standings show the badge; the schedule shows none', async ({ browser }) => {
	const page = await browser.newPage(as(me)); // the test above left First Blood on
	await page.goto(`/seasons/${slug}`);
	const row = page.getByRole('row').filter({ hasText: name });
	const badge = row.getByRole('button', { name: /^Badge: First Blood/ });
	await expect(badge).toBeVisible();
	// Tapping the badge explains it, and the name beside it is still its own link.
	await badge.click();
	await expect(page.getByText('Win the first game of a match.')).toBeVisible();
	await expect(row.getByRole('link', { name })).toBeVisible();
	await page.goto(`/seasons/${slug}/schedule`);
	await expect(page.getByRole('img', { name: /^Badge:/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: /^Badge:/ })).toHaveCount(0);
});

test('without JavaScript the pickers are plain selects', async ({ browser }) => {
	const page = await browser.newPage({ ...as(me), javaScriptEnabled: false });
	await page.goto(`/players/${me}`);
	await page.getByText('Customize profile', { exact: true }).click();
	const form = page.getByRole('form', { name: 'Customize your profile' });
	await form.getByLabel('Title').selectOption({ label: 'Lucky Roller' });
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').first()).toContainText('Profile updated');
	await expect(page.getByRole('region', { name }).getByText(/^Lucky Roller · /)).toBeVisible();
});

test('the title shows under the name in standings, match rows and the match page', async ({
	page
}) => {
	// A visitor; the tests above left Lucky Roller and First Blood on.
	const read = new RegExp(`^${name} ?, Lucky Roller$`); // the line is read with the name
	await page.goto(`/seasons/${slug}`);
	const row = page.getByRole('row').filter({ hasText: name });
	await expect(row.getByRole('link', { name: read })).toBeVisible();
	await expect(row.getByText('Lucky Roller', { exact: true })).toBeVisible();
	// Nothing changes for a player with no title.
	const other = playerName('cosmetics', 2);
	await expect(
		page.getByRole('row').filter({ hasText: other }).getByRole('link', { name: other, exact: true })
	).toBeVisible();
	for (const path of [
		`/seasons/${slug}/schedule`,
		`/seasons/${slug}/players/${player('cosmetics', 2)}`
	]) {
		await page.goto(path);
		const rows = page.getByRole('link', { name: new RegExp(`${name} ?, Lucky Roller`) });
		await expect(rows.first()).toBeVisible();
		await expect(rows.first().getByText('Lucky Roller', { exact: true })).toBeVisible();
	}
	await page.goto(`/seasons/${slug}/matches/${ids[0]}`);
	await expect(page.getByRole('link', { name: read })).toBeVisible();
	await expect(page.getByText('Lucky Roller', { exact: true })).toBeVisible();
});

test('a visitor hides cosmetics for themselves on every page, and brings them back', async ({
	browser
}) => {
	const page = await browser.newPage(); // not logged in; the tests above left a title and badge on
	const head = page.getByRole('region', { name });
	const worn = async (count: number) => {
		await expect(head.getByRole('button', { name: /^Badge: First Blood/ })).toHaveCount(count);
		const title = head.getByText('Lucky Roller ·', { exact: true });
		await (count ? expect(title).toBeVisible() : expect(title).toBeHidden());
	};
	await page.goto(`/players/${me}`);
	await worn(1);
	await page.getByRole('button', { name: 'Hide titles and badges' }).click();
	await worn(0);
	await expect(head.getByRole('heading', { name })).toBeVisible(); // the plain name stays
	await page.goto(`/seasons/${slug}/players/${me}`);
	await worn(0);
	await page.goto(`/seasons/${slug}`);
	await expect(page.getByRole('button', { name: /^Badge:/ })).toHaveCount(0);
	const row = page.getByRole('row').filter({ hasText: name });
	await expect(row.getByRole('link', { name, exact: true })).toBeVisible();
	await expect(row.getByText('Lucky Roller', { exact: true })).toBeHidden();
	await page.goto(`/seasons/${slug}/schedule`);
	await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible();
	await expect(page.getByRole('link', { name: /Lucky Roller/ })).toHaveCount(0);
	await expect(page.getByText('Lucky Roller', { exact: true }).first()).toBeHidden(); // in the DOM

	await page.goto(`/players/${me}`);
	await page.getByRole('button', { name: 'Show them again' }).click();
	await worn(1);
});

test('with cosmetics hidden, the owner still sees their picks in Customize', async ({
	browser
}) => {
	const page = await browser.newPage(as(me));
	// The badge is a button in two places: the page header and the preview's standings row.
	const badges = page.getByRole('region', { name }).getByRole('button', { name: /^Badge:/ });
	await page.goto(`/players/${me}?customize`);
	await expect(badges).toHaveCount(2);
	await page.getByRole('button', { name: 'Hide titles and badges' }).click();
	await page.goto(`/players/${me}?customize`);
	await expect(badges).toHaveCount(1); // the preview's
	const form = page.getByRole('form', { name: 'Customize your profile' });
	await expect(form.getByRole('button', { name: /^Badge: First Blood/ })).toBeVisible();
});

test("another player can't customize someone else's profile", async ({ browser }) => {
	const page = await browser.newPage(as(player('cosmetics', 2)));
	await page.goto(`/players/${me}`);
	await expect(page.getByText('Customize profile')).toHaveCount(0);
	// A hand-made same-origin POST (the production build's CSRF check passes it).
	const res = await page.request.post(`/players/${me}?/customize`, {
		form: { title: 'champion', badge: '' },
		headers: { origin: `http://localhost:${PORT}` }
	});
	expect(res.status()).toBe(403);
	await page.goto(`/players/${me}`);
	await expect(page.getByRole('region', { name }).getByText(/^Champion · /)).toHaveCount(0);
});

// Saving Customize leaves the page at ?/customize; the switch there must not re-run that action.
test('hiding right after a save keeps the picks and hides them', async ({ browser }) => {
	const page = await browser.newPage(as(me));
	await page.goto(`/players/${me}?customize`);
	const form = page.getByRole('form', { name: 'Customize your profile' });
	await form.getByRole('button', { name: /^Title / }).click();
	await form.getByRole('option', { name: 'Lucky Roller', exact: true }).click();
	await form.getByRole('button', { name: /^Badge / }).click();
	await form.getByRole('option', { name: 'First Blood', exact: true }).click();
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').first()).toContainText('Profile updated');
	expect(new URL(page.url()).search).toBe('?/customize');

	await page.getByRole('button', { name: 'Hide titles and badges' }).click();
	await expect(page.getByRole('button', { name: 'Show them again' })).toBeVisible();
	const cookies = await page.context().cookies();
	expect(cookies.find((c) => c.name === 'cosmetics')?.value).toBe('off');

	await page.getByRole('button', { name: 'Show them again' }).click();
	const head = page.getByRole('region', { name });
	await expect(head.getByText(/^Lucky Roller · /)).toBeVisible();
	await expect(head.getByRole('button', { name: /^Badge: First Blood/ })).toBeVisible();
});

test("a legend's mastery is worn as title and badge, on the career page and the standings", async ({
	browser
}) => {
	const page = await browser.newPage(as(me));
	await page.goto(`/players/${me}`);
	await page.getByText('Customize profile', { exact: true }).click();
	const form = page.getByRole('form', { name: 'Customize your profile' });
	for (const [field, option] of [
		['Title', 'Bronze Jinx'],
		['Badge', 'Jinx · Bronze']
	]) {
		await form.getByRole('button', { name: new RegExp(`^${field} `) }).click();
		await form.getByRole('option', { name: option, exact: true }).click();
	}
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').first()).toContainText('Profile updated');
	const label = 'Badge: Jinx · Bronze. Bronze mastery: 3 or more matches as Jinx. Bronze rank.';
	const head = page.getByRole('region', { name });
	await expect(head.getByText(/^Bronze Jinx · /)).toBeVisible();
	await expect(head.getByRole('button', { name: label })).toBeVisible();

	await page.goto(`/seasons/${slug}`);
	await expect(
		page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: label })
	).toBeVisible();
});

test('a legend whose rank was lost stays equipped when the other slot is saved', async ({
	browser
}) => {
	const page = await browser.newPage(as(me)); // the test above left Jinx on both slots
	seedResult(ids[0], 2, 0, { legends: ['Vi', 'Ahri'] }); // a corrected result: two Jinx matches
	await page.goto(`/players/${me}?customize`);
	const form = page.getByRole('form', { name: 'Customize your profile' });
	await expect(form.getByRole('button', { name: /^Title Jinx · no rank now/ })).toBeVisible();
	await form.getByRole('button', { name: /^Badge / }).click();
	await form.getByRole('option', { name: 'First Blood', exact: true }).click();
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').first()).toContainText('Profile updated');
	const head = page.getByRole('region', { name });
	await expect(head.getByText(/^Bronze Jinx · /)).toHaveCount(0); // no rank, no title shown

	seedResult(ids[0], 2, 0, { legends: ['Jinx', 'Ahri'] }); // the rank is back, and so is the title
	await page.goto(`/players/${me}`);
	await expect(head.getByText(/^Bronze Jinx · /)).toBeVisible();
});
