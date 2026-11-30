import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { playerAchievements, players } from '#lib/server/db/schema.ts';
import { equip, ownedAchievements } from '#lib/server/cosmetics.ts';
import { seedPlayers } from '#lib/server/test/seed.ts';

const earn = (playerId: string, ids: string[]) =>
	db
		.insert(playerAchievements)
		.values(
			ids.map((achievementId) => ({
				playerId,
				achievementId,
				unlockedAt: new Date(),
				seasonId: null
			}))
		)
		.run();
const slots = (id: string) => {
	const p = db.select().from(players).where(eq(players.id, id)).get()!;
	return [p.titleAchievement, p.badgeAchievement];
};

describe('equip', () => {
	it('saves owned achievements in both slots', () => {
		seedPlayers(2);
		earn('p1', ['first-blood', 'champion']);
		expect(ownedAchievements('p1')).toEqual(new Set(['first-blood', 'champion']));
		expect(equip('p1', { title: 'champion', badge: 'first-blood' })).toBeNull();
		expect(slots('p1')).toEqual(['champion', 'first-blood']);
		expect(slots('p2')).toEqual([null, null]);
	});

	it('refuses an achievement the player does not own, saving nothing', () => {
		seedPlayers(2);
		earn('p1', ['first-blood']);
		earn('p2', ['champion']);
		expect(equip('p1', { title: 'first-blood', badge: 'champion' })).toBe('badge');
		expect(slots('p1')).toEqual([null, null]);
	});

	it('refuses an id no longer in the list', () => {
		seedPlayers(1);
		earn('p1', ['first-blood', 'renamed-bronze']);
		expect(equip('p1', { title: 'renamed-bronze', badge: null })).toBe('title');
	});

	it('clears a slot', () => {
		seedPlayers(1);
		earn('p1', ['first-blood']);
		equip('p1', { title: 'first-blood', badge: 'first-blood' });
		expect(equip('p1', { title: null, badge: 'first-blood' })).toBeNull();
		expect(slots('p1')).toEqual([null, 'first-blood']);
	});
});
