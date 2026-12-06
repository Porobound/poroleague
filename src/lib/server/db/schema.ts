import { sql } from 'drizzle-orm';
import { blob, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { HOLIDAY_STATUSES } from '#lib/league/holiday.ts';

const createdAt = () =>
	integer('created_at', { mode: 'timestamp' })
		.notNull()
		.default(sql`(unixepoch())`);

export const players = sqliteTable('players', {
	id: text('id').primaryKey(), // random, from newPlayerId(); not the Discord id
	discordId: text('discord_id').unique(), // null once erased
	displayName: text('display_name').notNull(),
	avatar: text('avatar'),
	erasedAt: integer('erased_at', { mode: 'timestamp' }),
	// Equipped cosmetics (#143): an achievement id the player earned, or `mastery:<legend key>` for a
	// legend's mastery (src/lib/league/mastery.ts).
	titleAchievement: text('title_achievement'),
	badgeAchievement: text('badge_achievement')
});

// The one test for an erased player, as a column for selects.
export const former = () => sql<boolean>`${players.erasedAt} is not null`.mapWith(Boolean);

export const sessions = sqliteTable('sessions', {
	id: text('id').primaryKey(),
	playerId: text('player_id')
		.notNull()
		.references(() => players.id),
	accessToken: text('access_token').notNull(),
	isOrganizer: integer('is_organizer', { mode: 'boolean' }).notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull()
});

export const seasons = sqliteTable('seasons', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	slug: text('slug').notNull().unique(),
	name: text('name').notNull(),
	status: text('status', { enum: ['draft', 'signup', 'groups', 'play', 'topcut', 'finished'] })
		.notNull()
		.default('draft'),
	startDate: text('start_date'), // ISO date
	roundsPerWeek: integer('rounds_per_week').notNull().default(2),
	publishedRound: integer('published_round').notNull().default(0), // players see rounds up to this
	deadline: text('deadline'), // ISO date
	topCutSize: integer('top_cut_size'),
	topCutDate: text('top_cut_date'), // ISO date, display only
	maxPlayers: integer('max_players').notNull().default(128),
	groupSize: integer('group_size').notNull().default(16),
	createdAt: createdAt(),
	// Soft delete: hidden everywhere, data kept, restorable by clearing these two columns (and the slug suffix).
	deletedAt: integer('deleted_at', { mode: 'timestamp' }),
	deletedBy: text('deleted_by').references(() => players.id)
});

export const entries = sqliteTable(
	'entries',
	{
		seasonId: integer('season_id')
			.notNull()
			.references(() => seasons.id),
		playerId: text('player_id')
			.notNull()
			.references(() => players.id),
		group: integer('group_no'),
		dropped: integer('dropped', { mode: 'boolean' }).notNull().default(false),
		tiebreak: integer('tiebreak'), // organizer-set rank for unresolved ties, lower first
		seed: integer('seed'), // top-cut seed, 1 = best; set when the bracket is published
		slot: integer('slot'), // position in the first round (0-based); byes leave gaps
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.seasonId, t.playerId] })]
);

export const matches = sqliteTable(
	'matches',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		seasonId: integer('season_id')
			.notNull()
			.references(() => seasons.id),
		stage: text('stage', { enum: ['group', 'playoff'] })
			.notNull()
			.default('group'),
		group: integer('group_no'),
		round: integer('round').notNull(),
		slot: integer('slot'), // playoff: position within the round (0-based)
		walkoverId: text('walkover_id').references(() => players.id), // playoff: advanced without playing
		p1Id: text('p1_id')
			.notNull()
			.references(() => players.id),
		p2Id: text('p2_id')
			.notNull()
			.references(() => players.id),
		p1Games: integer('p1_games'),
		p2Games: integer('p2_games'),
		games: text('games'), // per game: '1', '2' or 'D'; null if reported as counts only
		p1Legend: text('p1_legend'),
		p2Legend: text('p2_legend'),
		diceWinnerId: text('dice_winner_id').references(() => players.id),
		reportedBy: text('reported_by').references(() => players.id),
		reportedAt: integer('reported_at', { mode: 'timestamp' }),
		flaggedBy: text('flagged_by').references(() => players.id),
		flagReason: text('flag_reason'),
		flagResolvedBy: text('flag_resolved_by').references(() => players.id),
		flagResolvedAt: integer('flag_resolved_at', { mode: 'timestamp' }),
		// Replays go public only once both players have published.
		p1PublishReplay: integer('p1_publish_replay', { mode: 'boolean' }).notNull().default(false),
		p2PublishReplay: integer('p2_publish_replay', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [index('matches_season_idx').on(t.seasonId)]
);

// A RiftAtlas replay file: one player's download of one game of a match, so a game has up to two.
export const replays = sqliteTable(
	'replays',
	{
		matchId: integer('match_id')
			.notNull()
			.references(() => matches.id),
		game: integer('game').notNull(), // 1-based
		// RiftAtlas' id of the game: both players' files of it share it, and it is on one match only.
		replayId: text('replay_id').notNull(),
		uploadedBy: text('uploaded_by')
			.notNull()
			.references(() => players.id),
		// The file shows both decks and hands; otherwise only the uploader's.
		bothSides: integer('both_sides', { mode: 'boolean' }).notNull(),
		data: blob('data', { mode: 'buffer' }).notNull(), // the JSON file, gzipped
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ columns: [t.matchId, t.game, t.uploadedBy] }),
		index('replays_replay_id_idx').on(t.replayId)
	]
);

export const audit = sqliteTable(
	'audit',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		seasonId: integer('season_id')
			.notNull()
			.references(() => seasons.id),
		matchId: integer('match_id').references(() => matches.id),
		actorId: text('actor_id')
			.notNull()
			.references(() => players.id),
		action: text('action').notNull(), // report | edit | flag | resolve | drop | ...
		before: text('before', { mode: 'json' }),
		after: text('after', { mode: 'json' }),
		createdAt: createdAt()
	},
	(t) => [index('audit_season_idx').on(t.seasonId)]
);

// A player's holiday request for one season; approving it unlocks their matches in those weeks.
export const holidays = sqliteTable(
	'holidays',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		seasonId: integer('season_id')
			.notNull()
			.references(() => seasons.id),
		playerId: text('player_id')
			.notNull()
			.references(() => players.id),
		from: text('from_date').notNull(), // ISO date, first day away
		to: text('to_date').notNull(), // ISO date, last day away
		status: text('status', { enum: HOLIDAY_STATUSES }).notNull().default('pending'),
		decidedBy: text('decided_by').references(() => players.id),
		decidedAt: integer('decided_at', { mode: 'timestamp' }),
		reason: text('reason'), // reject reason: shown to the player only, never audited
		createdAt: createdAt()
	},
	(t) => [index('holidays_season_idx').on(t.seasonId)]
);

// Earned once, kept forever: later edits, flags, drops and voids never remove a row. Ids are
// definitions in src/lib/league/achievements.ts.
export const playerAchievements = sqliteTable(
	'player_achievements',
	{
		playerId: text('player_id')
			.notNull()
			.references(() => players.id),
		achievementId: text('achievement_id').notNull(),
		unlockedAt: integer('unlocked_at', { mode: 'timestamp' }).notNull(), // the triggering result or season event
		seasonId: integer('season_id').references(() => seasons.id)
	},
	(t) => [primaryKey({ columns: [t.playerId, t.achievementId] })]
);
