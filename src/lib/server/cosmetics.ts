import { eq } from 'drizzle-orm';
import {
	canEquip,
	picks,
	SLOTS,
	type Equipped,
	type Picks,
	type Slot
} from '#lib/league/cosmetics.ts';
import { isMasteryId, type Ranks } from '#lib/league/mastery.ts';
import { masteryRanks } from '#lib/server/achievements.ts';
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

export const ranksOf = (playerId: string) => masteryRanks(db, [playerId]).get(playerId)!;

// Adds the mastery ranks that look() needs, in one batched read for the players who wear a legend;
// the rest read nothing. `read` false hands the list back as it is, for callers that draw no
// cosmetics.
export function withMastery<T extends Equipped & { playerId: string }>(
	list: T[],
	read = true
): (T & { mastery?: Ranks })[] {
	if (!read) return list;
	const wear = list.filter(
		(e) => isMasteryId(e.titleAchievement) || isMasteryId(e.badgeAchievement)
	);
	const r = masteryRanks(
		db,
		wear.map((e) => e.playerId)
	);
	return list.map((e) => ({ ...e, mastery: r.get(e.playerId) }));
}

// Saves the slots given, or nothing: returns the first slot the player may not fill, else null.
// A slot left out, or sent as what it already holds, stays as it is without a check (a legend
// whose rank was lost is kept); null clears it. Anything newly chosen is checked, mastery worked
// out now. The caller checks who is logged in.
export function equip(playerId: string, p: Partial<Picks>): Slot | null {
	const owned = ownedAchievements(playerId);
	const now = db.select().from(players).where(eq(players.id, playerId)).get();
	const held = now ? picks(now) : { title: null, badge: null };
	const given = SLOTS.filter((s) => s in p && (p[s] ?? null) !== held[s]);
	const ranks = given.some((s) => isMasteryId(p[s] ?? null)) ? ranksOf(playerId) : {};
	const bad = given.find((s) => !canEquip(s, p[s] ?? null, owned, ranks));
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
