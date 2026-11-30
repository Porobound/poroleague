import { ACHIEVEMENTS, achievementById, type Achievement } from '#lib/league/achievements.ts';
import {
	legendById,
	masteryId,
	MASTERY_NEEDS,
	MASTERY_RANKS,
	portrait,
	type Ranks
} from '#lib/league/mastery.ts';
import { compareRank, RANK_NAME, type Rank } from '#lib/league/ranks.ts';
import { LEGENDS, type Legend } from '#lib/legends.ts';

// Profile cosmetics: the title and the badge are an achievement the player earned (never removed,
// so it stays valid) or a legend they hold a mastery rank in. A legend is stored, not its rank:
// it shows at the player's current rank, and shows nothing while they hold none.
export const SLOTS = ['title', 'badge'] as const;
export type Slot = (typeof SLOTS)[number];
export type Picks = Record<Slot, string | null>;
// The players columns, as seasonEntries selects them; `mastery` is the player's ranks, read only
// when a slot holds a legend (withMastery).
export type Equipped = {
	titleAchievement: string | null;
	badgeAchievement: string | null;
	mastery?: Ranks;
};
export const NOTHING: Equipped = {
	titleAchievement: null,
	badgeAchievement: null
};

export const picks = (e: Equipped): Picks => ({
	title: e.titleAchievement,
	badge: e.badgeAchievement
});

// What an id stands for for this player: a known achievement, or a legend at its current rank.
// Ownership of an achievement is checked by the caller.
export type Item =
	| { kind: 'achievement'; achievement: Achievement }
	| { kind: 'mastery'; legend: Legend; rank: Rank };
export function item(id: string | null, ranks: Ranks = {}): Item | null {
	if (!id) return null;
	const a = achievementById.get(id);
	if (a) return { kind: 'achievement', achievement: a };
	const legend = legendById.get(id);
	const rank = legend && ranks[legend];
	return rank ? { kind: 'mastery', legend: legend!, rank } : null;
}

// null clears the slot. Otherwise a known achievement the player owns, or a legend they hold a rank
// in; as a title, only an achievement that gives one.
export function canEquip(
	slot: Slot,
	value: string | null,
	owned: ReadonlySet<string>,
	ranks: Ranks = {}
) {
	if (value === null) return true;
	const it = item(value, ranks);
	if (it?.kind === 'mastery') return true;
	return !!it && owned.has(value) && (slot === 'badge' || !!it.achievement.title);
}

export type Badge = { name: string; description: string; icon: string; rank: Rank };
export type Look = { title: string | null; badge: Badge | null };

// null: an achievement that gives no title.
export const titleText = (it: Item) =>
	it.kind === 'achievement' ? (it.achievement.title ?? null) : `${RANK_NAME[it.rank]} ${it.legend}`;
// A legend's badge is drawn as the season showcase draws mastery: its portrait in the rank's ring.
export function badgeOf(it: Item): Badge {
	if (it.kind === 'achievement') {
		const { name, description, icon, rank } = it.achievement;
		return { name, description, icon, rank };
	}
	const need = MASTERY_NEEDS[MASTERY_RANKS.indexOf(it.rank)];
	return {
		name: `${it.legend} · ${RANK_NAME[it.rank]}`,
		description: `${RANK_NAME[it.rank]} mastery: ${need} or more matches as ${it.legend}.`,
		icon: portrait(it.legend),
		rank: it.rank
	};
}

// What pages draw. An id no longer in the list, a legend without a rank, or a title-less achievement
// worn as a title draws nothing.
export function look(e: Equipped): Look {
	const t = item(e.titleAchievement, e.mastery);
	const b = item(e.badgeAchievement, e.mastery);
	return { title: t && titleText(t), badge: b && badgeOf(b) };
}

// No badge: a worn legend the player has lost the rank in, kept so a save leaves it as it is.
export type Option = { id: string; label: string; badge?: Badge };
export type Choices = { titles: Option[]; badges: Option[] };

// The Customize pickers: only what the player earned (as titles, only what gives one), highest
// rank first as on the career page, list order within a rank; then one entry per ranked legend,
// highest rank first; then a worn legend without a rank, last in its slot.
export function choices(
	owned: ReadonlySet<string>,
	ranks: Ranks = {},
	worn: Picks = { title: null, badge: null }
): Choices {
	const legends = LEGENDS.flatMap((legend) => {
		const rank = ranks[legend];
		return rank ? [{ kind: 'mastery' as const, legend, rank }] : [];
	}).sort((a, b) => compareRank(b.rank, a.rank));
	const mine: [string, Item][] = [
		...ACHIEVEMENTS.filter((a) => owned.has(a.id))
			.sort((a, b) => compareRank(b.rank, a.rank))
			.map((a): [string, Item] => [a.id, { kind: 'achievement', achievement: a }]),
		...legends.map((m): [string, Item] => [masteryId(m.legend), m])
	];
	const opt = ([id, it]: [string, Item], label: string): Option => ({
		id,
		label,
		badge: badgeOf(it)
	});
	const kept = (id: string | null): Option[] => {
		const legend = id ? legendById.get(id) : undefined;
		return legend && !ranks[legend] ? [{ id: id!, label: `${legend} · no rank now` }] : [];
	};
	return {
		titles: [
			...mine.flatMap((m) => {
				const t = titleText(m[1]);
				return t ? [opt(m, t)] : [];
			}),
			...kept(worn.title)
		],
		badges: [...mine.map((m) => opt(m, badgeOf(m[1]).name)), ...kept(worn.badge)]
	};
}
