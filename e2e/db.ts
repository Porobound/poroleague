// Direct writes to the e2e database, for seeding what a flow starts from. The site allows one
// running season at a time, so each spec seeds its own in beforeAll and removes it in afterAll.
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { replayFile } from '../src/lib/server/test/replayFile.ts';
import { DB, ORGANIZER, SEASONS, player, playerName, token, type SeasonKey } from './fixtures.ts';

type Db = Database.Database;
const ROUNDS = [
	[1, 1, 2],
	[1, 3, 4],
	[2, 1, 3],
	[2, 2, 4],
	[3, 1, 4],
	[3, 2, 3]
];

function write(fn: (db: Db) => void) {
	const db = new Database(DB);
	try {
		db.transaction(fn)(db);
	} finally {
		db.close();
	}
}

// A player linked to a Discord account (same id), with a day-long session; log in with `as(id)`.
function addPlayer(db: Db, id: string, name: string, organizer = false) {
	db.prepare('insert or ignore into players (id, discord_id, display_name) values (?, ?, ?)').run(
		id,
		id,
		name
	);
	db.prepare(
		"insert or ignore into sessions (id, player_id, access_token, is_organizer, expires_at) values (?, ?, 'e2e', ?, ?)"
	).run(
		createHash('sha256').update(token(id)).digest('hex'),
		id,
		organizer ? 1 : 0,
		Math.floor(Date.now() / 1000) + 24 * 3600
	);
}

const addPlayers = (db: Db, key: SeasonKey, count: number) => {
	for (let n = 1; n <= count; n++) addPlayer(db, player(key, n), playerName(key, n));
};

export const seedOrganizer = () => write((db) => addPlayer(db, ORGANIZER, 'Org', true));

// The flow's players, in no season.
export const seedPlayers = (key: SeasonKey, count: number) =>
	write((db) => addPlayers(db, key, count));

// A season with no players or matches, e.g. in signup or still a draft.
export const seedEmptySeason = (key: SeasonKey, status: 'draft' | 'signup') =>
	write((db) => {
		unlist(db, key);
		db.prepare('insert into seasons (slug, name, status) values (?, ?, ?)').run(
			SEASONS[key],
			`E2E ${key}`,
			status
		);
	});

// Signs up players `from`…`to` of the flow to its season, as if they joined through the site.
export const seedEntries = (key: SeasonKey, from: number, to: number) =>
	write((db) => {
		const add = db.prepare(
			'insert into entries (season_id, player_id) select id, ? from seasons where slug = ?'
		);
		for (let n = from; n <= to; n++) add.run(player(key, n), SEASONS[key]);
	});

// Four players in a season in play, one group, the full round robin scheduled. Returns the match
// ids in schedule order: round 1: 1v2, 3v4 · round 2: 1v3, 2v4 · round 3: 1v4, 2v3.
export function seedSeason(
	key: SeasonKey,
	values: { publishedRound: number; startDate?: string; deadline?: string; topCut?: number }
) {
	const ids: number[] = [];
	write((db) => {
		unlist(db, key);
		addPlayers(db, key, 4);
		const { id } = db
			.prepare(
				"insert into seasons (slug, name, status, published_round, start_date, deadline, top_cut_size) values (?, ?, 'play', ?, ?, ?, ?) returning id"
			)
			.get(
				SEASONS[key],
				`E2E ${key}`,
				values.publishedRound,
				values.startDate ?? null,
				values.deadline ?? null,
				values.topCut ?? null
			) as {
			id: number;
		};
		for (let n = 1; n <= 4; n++)
			db.prepare('insert into entries (season_id, player_id, group_no) values (?, ?, 1)').run(
				id,
				player(key, n)
			);
		const add = db.prepare(
			'insert into matches (season_id, group_no, round, p1_id, p2_id) values (?, 1, ?, ?, ?) returning id'
		);
		for (const [round, a, b] of ROUNDS)
			ids.push((add.get(id, round, player(key, a), player(key, b)) as { id: number }).id);
	});
	return ids;
}

// A result reported by p1 (Ahri vs Annie unless given, p1 won the roll; per-game sequence only if
// given, like results from before per-game reporting), optionally flagged by p2,
// with the audit rows the site would write.
export const seedResult = (
	matchId: number,
	p1Games: number,
	p2Games: number,
	{
		flag,
		legends = ['Ahri', 'Annie'],
		games = null
	}: { flag?: string; legends?: [string, string]; games?: string | null } = {}
) =>
	write((db) => {
		db.prepare(
			`update matches set p1_games = ?, p2_games = ?, games = ?, p1_legend = ?, p2_legend = ?,
			 dice_winner_id = p1_id, reported_by = p1_id, reported_at = unixepoch(),
			 flagged_by = iif(? is null, null, p2_id), flag_reason = ? where id = ?`
		).run(p1Games, p2Games, games, ...legends, flag ?? null, flag ?? null, matchId);
		const log = db.prepare(
			`insert into audit (season_id, match_id, actor_id, action, after)
			 select season_id, id, iif(@action = 'report', p1_id, p2_id), @action, iif(@action = 'report',
			   json_object('games', games, 'p1Games', p1_games, 'p2Games', p2_games, 'p1Legend', p1_legend,
			     'p2Legend', p2_legend, 'diceWinnerId', dice_winner_id),
			   json_object('flagReason', flag_reason))
			 from matches where id = @id`
		);
		log.run({ action: 'report', id: matchId });
		if (flag) log.run({ action: 'flag', id: matchId });
	});

// A replay of one game of a reported match (the legends must be the result's), uploaded by the
// match's player `side`, showing both sides or only the uploader's.
export const seedReplay = (
	matchId: number,
	game: number,
	{ side = 1, bothSides = true }: { side?: 1 | 2; bothSides?: boolean } = {}
) =>
	write((db) =>
		db
			.prepare(
				`insert into replays (match_id, game, replay_id, uploaded_by, both_sides, data)
				 select id, ?, ?, iif(? = 1, p1_id, p2_id), ?, ? from matches where id = ?`
			)
			.run(
				game,
				`seed:${matchId}:${game}`,
				side,
				Number(bothSides),
				gzipSync(
					replayFile({
						game,
						legends: ['Ahri, Fox', 'Annie, Fire'],
						hidden: bothSides ? undefined : 2 - side
					})
				),
				matchId
			)
	);

// Who said yes to publishing the match's replays; both make them public.
export const publishReplays = (matchId: number, p1 = true, p2 = true) =>
	write((db) =>
		db
			.prepare('update matches set p1_publish_replay = ?, p2_publish_replay = ? where id = ?')
			.run(Number(p1), Number(p2), matchId)
	);

// A season whose group stage is over: groups of three (two by default), every match played
// (1 > 2 > 3, 4 > 5 > 6, …) and published, status topcut, top 2 per group.
export const seedFinishedGroups = (
	key: SeasonKey,
	groups = 2,
	[start, deadline] = ['2026-01-05', '2026-02-01']
) =>
	write((db) => {
		unlist(db, key);
		addPlayers(db, key, 3 * groups);
		const { id } = db
			.prepare(
				"insert into seasons (slug, name, status, top_cut_size, start_date, deadline, published_round) values (?, ?, 'topcut', 2, ?, ?, 1) returning id"
			)
			.get(SEASONS[key], `E2E ${key}`, start, deadline) as { id: number };
		const add = db.prepare('insert into entries (season_id, player_id, group_no) values (?, ?, ?)');
		const play = db.prepare(
			"insert into matches (season_id, group_no, round, p1_id, p2_id, p1_games, p2_games, p1_legend, p2_legend, dice_winner_id, reported_by, reported_at) values (?, ?, 1, ?, ?, 2, 0, 'Jinx', 'Viktor', ?, ?, unixepoch())"
		);
		for (const [g, a, b, c] of Array.from({ length: groups }, (_, i) => [
			i + 1,
			3 * i + 1,
			3 * i + 2,
			3 * i + 3
		])) {
			for (const n of [a, b, c]) add.run(id, player(key, n), g);
			for (const [x, y] of [
				[a, b],
				[a, c],
				[b, c]
			])
				play.run(id, g, player(key, x), player(key, y), player(key, x), player(key, x));
		}
	});

// A holiday request as the site stores it; decided ones get the organizer as decider.
export const seedHoliday = (
	key: SeasonKey,
	n: number,
	from: string,
	to: string,
	status: 'pending' | 'approved' | 'revoked' = 'pending'
) =>
	write((db) => {
		db.prepare(
			`insert into holidays (season_id, player_id, from_date, to_date, status, decided_by, decided_at)
			 select id, ?, ?, ?, ?, iif(? = 'pending', null, ?), iif(? = 'pending', null, unixepoch())
			 from seasons where slug = ?`
		).run(player(key, n), from, to, status, status, ORGANIZER, status, SEASONS[key]);
		if (status === 'approved')
			db.prepare(
				`insert into audit (season_id, actor_id, action, after)
				 select id, ?, 'holiday', json_object('holiday', ?, 'from', ?, 'to', ?, 'status', 'approved')
				 from seasons where slug = ?`
			).run(ORGANIZER, player(key, n), from, to, SEASONS[key]);
	});

export const renamePlayer = (id: string, name: string) =>
	write((db) => db.prepare('update players set display_name = ? where id = ?').run(name, id));

// Drops a player from the flow's season, as an organizer would: their matches become void.
export const dropPlayer = (key: SeasonKey, n: number) =>
	write((db) =>
		db
			.prepare(
				'update entries set dropped = 1 where player_id = ? and season_id = (select id from seasons where slug = ?)'
			)
			.run(player(key, n), SEASONS[key])
	);

// Marks a player erased without dropping them, as in a season that ended before the erasure.
export const markErased = (id: string) =>
	write((db) => db.prepare('update players set erased_at = unixepoch() where id = ?').run(id));

// Soft-deletes the flow's season and frees its slug, as deleteSeason does, so the next flow can
// have a running season of its own and a rerun after a failure can seed it again.
const unlist = (db: Db, key: SeasonKey) =>
	db
		.prepare(
			"update seasons set deleted_at = unixepoch(), deleted_by = ?, slug = slug || '~deleted-' || id where slug = ?"
		)
		.run(ORGANIZER, SEASONS[key]);
// Leaves a hole in the schedule: both players get a bye that round.
export const removeMatch = (id: number) =>
	write((db) => db.prepare('delete from matches where id = ?').run(id));

// Puts every stored time on one moment: `unixepoch()` in SQL knows nothing of a fake clock.
export const freezeTimes = (at: number) =>
	write((db) => {
		const s = Math.floor(at / 1000);
		const tables = db.prepare("select name from sqlite_master where type = 'table'").all() as {
			name: string;
		}[];
		for (const { name } of tables)
			for (const { name: col } of db.pragma(`table_info(${name})`) as { name: string }[])
				if (/_at$/.test(col) && col !== 'expires_at')
					db.prepare(`update "${name}" set ${col} = ? where ${col} is not null`).run(s);
		db.prepare('update sessions set expires_at = ?').run(s + 24 * 3600);
	});

export const removeSeason = (key: SeasonKey) => write((db) => unlist(db, key));

// `count` more reported round-1 matches of player `a` against `b` in the flow's season, `a` playing
// `legend`: enough for a high mastery rank (MASTERY_NEEDS), which the six scheduled matches are not.
export const seedLegendMatches = (
	key: SeasonKey,
	[a, b]: [number, number],
	legend: string,
	count: number
) =>
	write((db) => {
		const add = db.prepare(
			`insert into matches (season_id, group_no, round, p1_id, p2_id, p1_games, p2_games, p1_legend,
			 p2_legend, dice_winner_id, reported_by, reported_at)
			 select id, 1, 1, @a, @b, 2, 0, @legend, 'Ahri', @a, @a, unixepoch() from seasons where slug = @slug`
		);
		for (let i = 0; i < count; i++)
			add.run({ a: player(key, a), b: player(key, b), legend, slug: SEASONS[key] });
	});

// Achievements as if just earned (the site only awards on result writes, and seeds bypass them).
export const seedAchievements = (playerId: string, ids: string[]) =>
	write((db) => {
		const add = db.prepare(
			'insert or ignore into player_achievements (player_id, achievement_id, unlocked_at) values (?, ?, unixepoch())'
		);
		for (const id of ids) add.run(playerId, id);
	});

// Equipped cosmetics as if saved on the career page; seed the achievements first (seedAchievements).
export const seedCosmetics = (playerId: string, c: { title?: string; badge?: string }) =>
	write((db) =>
		db
			.prepare('update players set title_achievement = ?, badge_achievement = ? where id = ?')
			.run(c.title ?? null, c.badge ?? null, playerId)
	);
