import { ACHIEVEMENTS, achievementById, type Achievement } from '#lib/league/achievements.ts';
import { compareRank, type Rank } from '#lib/league/ranks.ts';

// Profile cosmetics: the title and the badge are an achievement the player earned. Earned rows are
// never removed, so an equipped item stays valid.
export const SLOTS = ['title', 'badge'] as const;
export type Slot = (typeof SLOTS)[number];
export type Picks = Record<Slot, string | null>;
// The players columns, as seasonEntries selects them.
export type Equipped = {
	titleAchievement: string | null;
	badgeAchievement: string | null;
};
export const NOTHING: Equipped = {
	titleAchievement: null,
	badgeAchievement: null
};

export const picks = (e: Equipped): Picks => ({
	title: e.titleAchievement,
	badge: e.badgeAchievement
});

// null clears the slot. Otherwise it must be a known achievement the player owns.
export function canEquip(_slot: Slot, value: string | null, owned: ReadonlySet<string>) {
	return value === null || (achievementById.has(value) && owned.has(value));
}

export type Badge = { name: string; description: string; icon: string; rank: Rank };
export type Look = { title: string | null; badge: Badge | null };
const badge = (a: Achievement): Badge => ({
	name: a.name,
	description: a.description,
	icon: a.icon,
	rank: a.rank
});

// What pages draw. An id no longer in the list draws nothing.
export function look(e: Equipped): Look {
	const get = (id: string | null) => (id ? achievementById.get(id) : undefined);
	const b = get(e.badgeAchievement);
	return { title: get(e.titleAchievement)?.title ?? null, badge: b ? badge(b) : null };
}

export type Option = { id: string; label: string; badge: Badge };
export type Choices = { titles: Option[]; badges: Option[] };

// The Customize pickers: only what the player earned, highest rank first as on the career page,
// list order within a rank.
export function choices(owned: ReadonlySet<string>): Choices {
	const mine = ACHIEVEMENTS.filter((a) => owned.has(a.id)).sort((a, b) =>
		compareRank(b.rank, a.rank)
	);
	const opt = (a: Achievement, label: string): Option => ({ id: a.id, label, badge: badge(a) });
	return {
		titles: mine.map((a) => opt(a, a.title)),
		badges: mine.map((a) => opt(a, a.name))
	};
}
