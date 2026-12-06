// A player wearing a legend's mastery as title and badge: the standings, their header, and the
// Customize picker offering legends after the achievements. Named to run last: its matches would
// shift the match ids the replay shots show.
import { test } from '@playwright/test';
import {
	freezeTimes,
	removeSeason,
	seedAchievements,
	seedCosmetics,
	seedResult,
	seedSeason
} from '../e2e/db.ts';
import { SEASONS, player } from '../e2e/fixtures.ts';
import { NOW, day } from './now.ts';
import { shot } from './shot.ts';

const s = `/seasons/${SEASONS.shotsMastery}`;
const me = player('shotsMastery', 1);

test.afterAll(() => removeSeason('shotsMastery'));

// Player 1 plays Jinx in all three rounds: bronze mastery.
test('a legend worn as title and badge', async ({ browser }) => {
	const [m12, m34, m13, m24, m14] = seedSeason('shotsMastery', {
		publishedRound: 3,
		startDate: day(-14),
		deadline: day(30)
	});
	for (const m of [m12, m13, m14]) seedResult(m, 2, 1, { legends: ['Jinx', 'Viktor'] });
	seedResult(m34, 2, 0);
	seedResult(m24, 0, 2);
	seedAchievements(me, ['first-blood']);
	seedCosmetics(me, { title: 'mastery:jinx', badge: 'mastery:jinx' });
	freezeTimes(NOW);
	await shot(browser, 'visitor-season-mastery', s);
	await shot(browser, 'player-career-customize-mastery', `/players/${me}?customize`, me);
});
