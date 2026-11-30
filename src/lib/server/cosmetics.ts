import { eq } from 'drizzle-orm';
import { canEquip, SLOTS, type Picks, type Slot } from '#lib/league/cosmetics.ts';
import { db } from '#lib/server/db/index.ts';
import { playerAchievements, players } from '#lib/server/db/schema.ts';

export const ownedAchievements = (playerId: string) =>
	new Set(
		db
			.select({ id: playerAchievements.achievementId })
			.from(playerAchievements)
			.where(eq(playerAchievements.playerId, playerId))
			.all()
			.map((r) => r.id)
	);

// Saves the slots given, or nothing: returns the first slot the player may not fill, else null.
// A slot left out stays as it is; null clears it. The caller checks who is logged in.
export function equip(playerId: string, p: Partial<Picks>): Slot | null {
	const owned = ownedAchievements(playerId);
	const given = SLOTS.filter((s) => s in p);
	const bad = given.find((s) => !canEquip(s, p[s] ?? null, owned));
	if (bad) return bad;
	if (!given.length) return null;
	db.update(players)
		.set({
			...('title' in p && { titleAchievement: p.title ?? null }),
			...('badge' in p && { badgeAchievement: p.badge ?? null })
		})
		.where(eq(players.id, playerId))
		.run();
	return null;
}
