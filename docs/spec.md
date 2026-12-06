# Poroleague — Spec

Public name: **Poroleague** (the league site). **Porobound** is the private Discord community it serves; UI copy says "Porobound" only when it means that server. Website for a small community Riftbound TCG league (~20–30 players). Players log in with Discord, self-report matches; organizers run the season.

## Season lifecycle

`draft → signup → groups → play → (topcut) → finished`

Only one season can be running (signup, groups, play or top cut) at a time; drafts and finished seasons are unlimited.

1. **draft** — organizer creates season: name, slug, start date, rounds per week (default 2), season deadline, top-cut size X (editable until the season finishes, since it only moves the line in the standings), signup limits (below). What can still change later: everything in draft; everything but the slug in signup; from groups on the signup limits lock; in play only name, deadline and top-cut size; in the top cut only the name, plus the size until the bracket is published; nothing once finished. A draft is private and edited freely; every later change to a setting writes a public `season` audit row.
2. **signup** — any member of the Discord guild can join until the season is full or an organizer closes signup. Players can withdraw while signup is open; organizers can remove a signup.
3. **groups** — group count is automatic: the fewest groups of at most the season's group size, kept within one player of each other (25 at size 16 → 13 + 12); organizer draws random groups, previews, swaps players, locks. Locking generates the round-robin schedule (circle method, byes on odd counts).

**Signup limits** (per season, `seasons.max_players` default 128, `seasons.group_size` default 16):

- Editable in draft and signup; locked from groups on (reopening signup unlocks them). Audited like other season fields.
- Group size 4–32. Max players 2 to `min(128, 8 × group size)`: at most 8 groups (`MAX_GROUPS`), never more than 128 players.
- Saving a max below the current signup count is refused ("30 already signed up. Remove players or set 30 or more."); nobody is removed automatically.
- Joining is refused once the season is full; a spot opens when someone withdraws or is removed. No waitlist.
- Signup page shows players: the count against the cap ("23 / 32 · 9 spots left"; just the count when the cap is 128), "Groups of up to N" with a live projection ("23 signed up → 2 groups of 11–12"), and the rough length ("2 rounds a week · about 6 weeks at this size": rounds of the largest projected group ÷ rounds per week, rounded up).
- Admin → Players lists signups in signup order (`entries.created_at`) with a `#` and the signup time until groups are locked; alphabetical by group from then on. A refused save keeps what the organizer typed. Withdrawing deletes the entry, so signing up again goes to the back.
- Out of scope: waitlist, a direct group-count setting, changing limits after the draw.

4. **play** — weeks of `roundsPerWeek` rounds (12-player group: 11 rounds ≈ 6 weeks). A match past its week shows as **overdue** (derived, no stored state); it still reports normally. Weeks are **published** one at a time by an organizer, so nobody can plan legend picks against opponents weeks ahead (the season's length is never hidden: "Week 2 of 7" and the week tabs always show), (`seasons.published_round`, the last visible round): players, organizers on public pages and the public API see only published rounds, except a holiday's early matches ([Holiday mode](#holiday-mode)); Admin → Matches shows all and blocks results for unpublished ones that no holiday unlocked. A published week can't be hidden again. Publishing still works after the deadline, so a late week can go out and have its results entered. A week can be published before it starts: its matches show as up next on the season and player pages and can be reported, but the calendar week still drives overdue status and the week's play-by date. Season deadline is hard: player reporting closes at the deadline. Once groups are drawn, the deadline can't be earlier than the last day of the final round's week: saving such a deadline and locking the groups are both refused. All dates/deadlines are in the league timezone (`LEAGUE_TZ = Europe/Helsinki`, config constant); deadline = 23:59 local on the deadline date.
5. **finished** — organizer enters results for any unplayed matches (else double loss), breaks unresolved ties, finalizes. The end-of-season step opens at the deadline, or earlier once every non-void match is reported, and only when every week is published. Finalizing is refused while a flag is open or a tie is unresolved, and can't be undone. Organizers enter and edit group results only while the season is in play.

**Top cut** (optional, `topCutSize` > 0): finalize moves the season to `topcut` instead of `finished`. Top X non-dropped players per group, seeded by rank then group (A1, B1, A2, …), standard bracket order with first-round same-group rematches swapped away; bracket = next power of two, byes to top seeds. Single elim, Bo3, same report flow; a level result advances the higher seed; no-shows are organizer walkovers. Organizer publishes the bracket and clicks **Finish season** → `finished`; that is refused until the final has a result and no top-cut flag is open, and the champion is announced then, not when the final is reported, so a disputed final is settled first. Nobody is dropped during the top cut, since a drop would rewrite the standings the bracket was seeded from: a withdrawal (or an erased player) is a walkover.

## Matches & scoring

- Bo3, reported game by game: each game is a win for either player or a draw (`matches.games`); game 1 is required, games 2 and 3 only if played, no gaps, nothing after a player's second win (`scoreGames`, `src/lib/league/score.ts`). Result = game score: 2-0, 2-1, 1-0, 1-1, 0-0 (and mirrors). A level score = draw (time / unfinished). 1-0 = win (time ran out or called early).
- Also recorded: each player's legend (chosen per match, pre-filled with player's last-used legend), dice-roll winner (per match).
- Points: win 3, draw 1, loss 0.
- Tiebreakers: points → head-to-head (mini-league among tied players, only once every tied pair has met or the deadline has passed) → game-win % → organizer decision (manual `tiebreak` rank). Any group result change clears those ranks and the organizer confirms the order again; top-cut results leave them alone. Mid-season, players yet to play rank below everyone on the same points.
- Unplayed at season deadline = double loss (0 pts both, counts as played + loss) unless organizer enters a result.
- **Drops** (only while the season is in play): organizer marks a player dropped → all their matches (played and unplayed) are void: kept in DB, excluded from standings. Dropped player can't report; shown as "dropped" in the group.
- Legends list lives in a config file (`src/lib/legends.ts`), updated by hand when sets release. Report form picks legends from this list (select, not free text).

## Reporting & trust

- Only signed-up, non-dropped players report, and only their own matches.
- Reporter's result counts immediately. The report form asks for confirmation before saving.
- A saved report is final: neither player edits it. Either player (the reporter included, for their own mistakes) flags it with a reason (required, up to 500 characters) to have an organizer fix it.
- After a flag: only organizers change the result. Organizer either edits the result or keeps it as reported; both resolve the flag (`flagResolvedBy`/`flagResolvedAt`). A resolved result can't be flagged again. A result an organizer entered or edited without a flag can still be flagged by its players: organizers get it wrong too.
- Every result change (report, edit, flag, organizer edit, drop) goes to a public audit log: who, what, when, before/after (rows of a match in an unpublished round appear once it's published).
- Either player may report an unreported match; the first report counts.
- Reporting closes at the season deadline; flagging stays open until the season is finalized, so a last-minute report can still be disputed. A flag (resolved or not) locks the result for both players.
- Void matches (a player dropped) can't be reported or flagged.
- Match page: `/seasons/[slug]/matches/[id]` (report, edit, flag, read-only).

## Replays

- Games are played on RiftAtlas, which keeps replays for 6 hours on a free account and longer with a subscription, and has no public API. So the league stores the replay JSON a player downloads there, gzipped in the `replays` table, 5 MB at most. A file is one player's download of one game, so a game of a reported match holds up to two: one per player, keyed on (match, game, uploader). The uploader is trusted to be the player whose file it is: nothing in the file links its viewer to a league player.
- A file always shows its uploader's deck and hand, and the opponent's only when the opponent had deck privacy off on RiftAtlas. Each row stores which: "both sides" when both players in the file's last frame have a deck.
- Either player adds or replaces their own file of a game once the result is in, at any time and without a flag. Organizers can delete any file but add none; a player deletes only their own. A match with an erased player takes none.
- Which game a file goes in: (1) the game already holding a file with its RiftAtlas id (both players' files of a game share it), whatever the file's own game number says; else (2) the game the file says it is, when that game holds no file; (3) when that game holds a file with another id, the uploader's or the opponent's, the uploader chooses the game, since a series that moved to a second RiftAtlas room has two files saying "game 1"; (4) a chosen game wins and replaces the uploader's own file there, even next to an opponent's file with another id: the site can't tell which of the two is misplaced. The same file again from its uploader changes nothing.
- A download is addressed by game and the uploader's slot in the match: `…/replay/<game>/<1|2>`; its file name carries the uploader's name.
- A file is refused unless it is a `riftatlas-replay` version 2 file between two players, its game is one the match had, it ended after the season was created and not in the future, and its RiftAtlas id is on no other match. Its legends must be the reported ones (by champion, either way round) when both are names in `src/lib/legends.ts`; names the league can't read (RiftAtlas in another language, a legend named differently) skip that check. Files aren't signed, so a hand-made one can pass. Player names aren't compared: RiftAtlas names differ from Discord names.
- An organizer edit that changes a legend or removes a game deletes the match's replays: they were checked against the old result.
- A replay shows its uploader's deck and hand. Only the two players and organizers see a match's replays until **both** players publish; then everyone who can see the match does, every file of the match included, and its rows carry a "Replay available" chip. Either player can unpublish. Adding, replacing or deleting a file doesn't unpublish: on a public match a new file is public at once, and the upload form says so before the player sends it. Deleting the match's last file clears both Publish presses, so "both published" always means the match has a replay.
- Watch downloads the file and opens `https://play.riftatlas.com/?replayFile=1`, where the viewer drops it; RiftAtlas takes no file by URL.
- Uploads, deletes and each player's publish or unpublish go to the audit log, on lines only organizers see: the public log would say who has a private replay and who hasn't agreed to publish. For the same reason the match page's data leaves the two publish flags out.
- Downloads are sent gzipped as stored (`content-encoding: gzip`).
- Replays are deleted when a player of the match is erased and when a top-cut result is cleared.
- The server's request body limit is raised to 6 MB for the upload (`BODY_SIZE_LIMIT`, server-wide).

## Holiday mode

A player going away asks for a holiday; once an organizer approves it, their matches in the covered unpublished weeks unlock early, so they and each opponent can play and report them before they go.

- **Request** on the player's own season page while the season is in play and has a start date (not dropped players: their matches are void). Limits, first failure shown: two valid dates, last ≥ first, first ≥ today (league date), at most 4 weeks (28 days), last ≤ season deadline, covers a week with rounds still unpublished, no overlap with the player's own pending or approved holidays; at most 5 requests a day per player. The player's cards show until the last day away, while in play. Posts to the organizer channel; not audited.
- **Statuses** (`holidays.status`): `pending` → `approved` / `rejected` (optional reason up to 500 characters, shown only to the player, never audited) / `cancelled` (by the player, while pending, not audited); `approved` → `revoked`. Approve, reject and revoke only while the season is in play, each with a public `holiday` audit row (`Alice — holiday 12–26 Nov approved`). Pending requests stay pending when the season ends.
- **Covered weeks**: weeks the range overlaps that have rounds (`src/lib/league/holiday.ts`). Week _w_ runs start date + 7(w−1) … + 7w − 1.
- **Unlocking** is derived, never stored: a group match unlocks while its round is unpublished and either player has an `approved` or `revoked` holiday covering its week. A revoke removes the On holiday badge but keeps unlocked matches visible and reportable. Top-cut matches never unlock.
- **Who sees an early match**: its two players on their season player pages ("Unlocked early") and the match page; organizers on Admin → Matches (editable) and the match page (view only, role re-checked with Discord). Nobody sees it on the schedule, season page, standings or API until its week is published.
- **Hidden results**: one rule, `isPublished(m, publishedRound)` (`src/lib/league/publish.ts`, SQL twin `publishedMatch()` in `schema.ts`), decides whether a result counts anywhere public: standings (an unpublished result counts as unplayed), legend stats, career, Elo, API, public audit log, results webhook. The season can't end early while any result waits for its week.
- **Discord**: a player report or organizer entry on an early match doesn't post to results; organizer edits post to the organizer channel. "Publish week N" posts each reported, non-void match of the published rounds to results.
- **On holiday** badge (approved only): on the player page head while the current week is one of their holiday weeks, and as a name tag on pairings in those weeks and in Admin → Season → Holidays. The matches a revoked holiday unlocked carry a **Holiday revoked** name tag instead, until their week is published.
- Dev data: `db:reseed-dev` seeds every state on the owner's opponents, `db:holiday-dev` adds a pending request (README → Fake players).

## Auth & roles

- Discord OAuth, scopes `identify guilds.members.read`. Hand-rolled (~60 lines), no auth library.
- At login: `GET /users/@me/guilds/{GUILD_ID}/member` with the user's token. 404 → not a guild member → login refused. Porobound is private: the refusal page offers no invite link, only "try again" (wrong Discord account) and browsing without login. Response gives server nickname (display name, fallback global name) and roles.
- Organizer = has `ORGANIZER_ROLE_ID`. Stored in session; **re-checked with Discord at most once a minute** on admin pages and actions (the member endpoint is heavily rate-limited), so a role change applies within a minute without re-login. If Discord refuses (429) or fails, the last known role is kept.
- Sessions in SQLite, ~7-day expiry. The cookie holds a random token and the database only its SHA-256, so a leaked database can't be replayed as logins. Display name refreshed each login.
- Login always shows Discord's consent screen (`prompt=consent`): its "Not you?" link is how a player switches accounts. The return path after login must be on this site, else `/`.
- Organizers may play; edits to their own matches are allowed and visible in the audit log.

## Organizer powers (`/admin` per season)

| Phase  | Actions                                                                                                                                                    |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup  | Create season, edit settings, delete season (soft: hidden, data kept, `deletedBy`/`deletedAt` recorded; typed slug once it has matches)                    |
| Signup | Open/close signup (closing draws the groups), remove signup, change max players / group size                                                               |
| Groups | Redraw, move player between groups, reopen signup (clears the draw), lock (generates schedule)                                                             |
| Play   | Edit any result, resolve flags, mark player dropped, publish the next week (posted to Discord when the webhook is set), approve, reject or revoke holidays |
| End    | Enter unplayed results, set tiebreak ranks, finalize season                                                                                                |

Not in UI: managing organizers (Discord role), legend list (config file), messaging (Discord).

## Pages (all public; login only for actions)

- `/` — the newest non-draft season if it's still running (redirect); else "next season coming soon" if a draft exists; else the newest finished season; no seasons → empty state
- `/admin` — organizers: season list, create season
- `/admin/players` — organizers only: Elo leaderboard across seasons (K 32, start 1500, a level game score is a draw, margin ignored; published, reported, non-walkover matches in the order reported) with each player's best finish
- `/players/[id]` — career: totals, season by season (linking to that season's player page), legends across seasons
- `/players/me`, `/seasons/[slug]/players/me` — links to share, not linked from the site: a redirect to the viewer's own career page or season player page, query string kept. Logged out → login, then back to the link; not in that season → the season page; no career page yet → `/`. A draft or deleted season is a 404, as on its other pages; logged out, any slug goes to login, so none is revealed.
- `/seasons` — archive
- `/api` — interactive API reference (Scalar) over the OpenAPI spec
- `/seasons/[slug]` — groups + standings. A draft is a 404 for everyone but organizers, who see this page as a preview; a draft's other pages are a 404 for all.
  - Column order: a viewer moves the standings' stat columns left or right under **Columns**. The order is a `standings-cols` cookie, per browser, written in the browser and read by the page load, so the server renders it; anything but an order of all six columns gives the default W, D, L, M, GW%, Pts. Phones hide W, D and L wherever they sit. Only this table; other tables and the API keep their order.
- `/seasons/[slug]/schedule` — rounds and results
- `/seasons/[slug]/players/[id]` — player page: a card with place in the group, gap to the top cut, season stats and form; place in the group after each round (a chart, with the same as a table) and how the matches went (results by score, best win streak, game-3 and dice-roll records); this season's matches, per-legend record ("played as": W-D-L + game-win % per legend; "against": W-D-L vs each opponent legend), "report" buttons, "who do I play this week"
- `/seasons/[slug]/legends` — season legend stats: picks, players, W-D-L, match/game win % per legend; win % hidden under 5 non-mirror matches; click a legend → players who used it with their record
- `/seasons/[slug]/top-cut` — the bracket, once published
- `/seasons/[slug]/matches/[id]` — match page: report, flag, replays
- `/seasons/[slug]/audit` — audit log
- `/rules`, `/privacy` — `docs/rules.md` (up to "Ideas for future seasons") and `docs/privacy.md`, rendered on the server
- `/login/failed`, `/login/not-member`, `/login/not-organizer` — where a refused login or admin visit lands
- Legend stats (both pages): void (dropped) matches and deadline double losses excluded. Legends page: mirror matches count as picks, not in W-D-L or win %. Player page: mirrors count as normal results.
- `/seasons/[slug]/admin` — organizer tools
- Report form: each game's winner (or draw), both legends, dice-roll winner.
- Match lists (schedule, season page, season player page, public top cut) are one-line rows; the match page and admin pages keep the full card. A row is one link to its match and names inside it aren't links. Legends show only once a result is in. A flagged result looks like any reported one: flags are organizer business. On the viewer's own open match "Report" takes the place of "vs". A match whose week isn't published carries "Early", or "Holiday revoked" when that applies. The player page is one list, early matches first, then newest round first.

## Achievements

Long-term goals across seasons, shown on the career page (`/players/[id]`). Definitions and checks are pure, in `src/lib/league/achievements.ts`. Ids are stored, so never rename one; a tiered id ends in its tier (`comeback-gold`, `seasons-silver`), so a tier's name can change freely.

- **Tiers:** bronze, silver, gold. A track's tiers read as a progression; one-offs have no tier. Each track names its own tiers.
- **Ranks:** every achievement also has a rank for how hard it is, wood to challenger (`src/lib/league/ranks.ts`): the colour of its ring. A track never drops a rank as it grows.
- **List** (42): Variety (Dabbler, Explorer, Polymath: 3 / 5 / 10 different legends at least twice each); Dice (Lucky, Charmed, Blessed: win 3 / 6 / 20 rolls); Seasons (Veteran, Old Guard, Elder: finish 2 / 3 / 5 seasons); Comeback (Comeback Kid, King, Emperor: win 1 / 5 / 15 matches after losing game 1); Wins (Contender, Closer, Finisher: win 5 / 15 / 40 matches); Streak (Warm, Hot, On Fire: win 3 / 5 / 8 in a row; a draw ends a run); Matches (Regular, Stalwart, Marathoner: play 15 / 30 / 60); and twenty-one one-offs: First Blood (win the first game of a match), On the Board (win a match), Clean Sweep (win 2–0), Stalemate (draw), Decider (win 5 matches in game 3), Dice Don't Matter (win 5 matches after losing the roll), Mirror Match (win with both on the same legend), Revenge (beat a player who beat you in an earlier season), Swept (lose 0–2), Snake Eyes (lose 5 rolls in a row), Top Cut (qualify for a top cut), Finalist (reach a top-cut final), Champion (win a season's top cut), Dynasty (win two); and, judged over a finished season, One Trick (more than half your matches as one legend), Flex Pick (5 different legends), Group Winner (first in your group), Giant Slayer (beat whoever finishes first in your group), Bubble (one place below the top-cut line), Participation Trophy (no win), Wooden Spoon (last in your group). First Blood, Comeback and Decider need per-game results. The newer ones are drawn with our own glyphs (`static/achievements/glyphs/`), not game icons.
- **Legend mastery** (`src/lib/league/mastery.ts`) is separate from achievements: a rank per legend from the counted matches played as it, bronze to challenger at 3 / 7 / 12 / 20 / 30 / 45 / 60 / 80 / 100 matches, and the count goes on past the top rank. Matches, not wins. It is derived on load, never stored, and dated by the match that reached the rank.
- **Finishing a season:** the group stage is finalized, the player wasn't dropped, and they played a counted match in it. Achievements judged over a whole season are awarded only then.
- **What counts:** matches, not games. A match counts if it's in a live season the player entered, it's public (`isPublished`: playoff, or its round is published), it has a score, no walkover, and it isn't void. Deadline double losses, walkovers, void matches and unpublished rounds don't count; playoff matches do. Flagged results count while the flag is open, since they're public.
- **Award-only:** earned once, kept forever (`player_achievements`). Later edits, flags, drops and voids never remove one.
- **Triggers:** report, organizer edit and keep-as-reported award both players; publishing a week, finalizing, cancelling a drop, publishing the top cut and finishing it award the whole season. Every server start also runs a backfill, so new rules reach past results.
- **Unlock date:** the report date of the match that crossed the threshold (a holiday result reported early is awarded only once its week is published, but still dated by its report). Seasons and everything judged over a season use the finalize; Top Cut the bracket's publication; Finalist, Champion and Dynasty the end of the top cut. A group place is read from the standings at the finalize, unplayed matches counted as double losses.
- **Bubble** is judged against the bracket as published, not the top-cut size at the finalize (it can still change until the publish): the first player in the group below its qualifiers, skipping dropped and erased players as the cut does. So it is awarded when the bracket is published, one player a group, dated by the finalize like the other season achievements. The publish stores each group's bubble in its audit row, so it can't move afterwards (an erased player, the backfill); a bracket published before that was stored names none, and keeps only the Bubbles already given. A season without a top cut, or whose bracket is never published, has no line and so no Bubble.
- **Display:** one list, one row per achievement: its medal (the icon in a chrome ring of its rank; dashed and grey while locked), the name and rank, the requirement, progress to the next level ("7/15", derived on load), and when earned the date and a link to the season it was earned in (no link while that season is deleted or a draft). A track is one row at the level reached. Earned come first, highest rank on top; then what is under way; then the rest from the easiest rank up. Ten a page, with All / Earned / Locked; both are links (`?show=`, `?page=`), so the list works without JavaScript. The summary counts earned out of all. Mastery is a second tab (`?tab=mastery`): every legend, played or not, ten a page, most played first or by name (`?sort=name`), with its medal, rank, matches, progress to the next rank and the date and season it reached its rank; the filter there reads Ranked / Unranked. The season player page carries a strip of the best of both, a row each: up to seven medals, highest rank first, each with a tooltip (name and requirement, on hover, keyboard focus or tap), then "+N" to the full list. A row with nothing earned is left out, and so is the strip for an erased player.
- **Adding one later** is a definition plus an icon: the start-up backfill awards it to everyone who already qualified, dated when they did. Lowering a threshold awards more players; raising one takes nothing away.
- In the API (`/players/{id}`), not in Discord posts. No manual or organizer awards.

## Profile cosmetics

Players show off what they earned: an achievement, or a legend they hold a mastery rank in. Rules are pure, in `src/lib/league/cosmetics.ts`; the ownership check is `equip` in `src/lib/server/cosmetics.ts`.

- **Slots:** one title and one badge, both optional. None equipped = plain name.
- **Where they come from:** achievements the player earned, and legend mastery: one choice per legend they hold a rank in (bronze or higher). The legend is equipped, not the rank: it always shows at the player's current rank, so it moves up as they play. If the rank is lost (a corrected result, changed thresholds), it shows nothing, without an error, and the slot is kept, so it comes back with the rank.
- **Title:** an earned achievement's title, or "<Rank> <Legend>" for mastery ("Gold Jinx"), as plain text under the player's name. A title says who the player is ("the Revenger" for Revenge, "Lucky Roller" for Lucky), so it is the achievement's name only where the name already does (Veteran, Champion); the list is `TITLES` in `achievements.ts`. First Blood, On the Board, Clean Sweep, Stalemate and Swept give no title, only a badge: under a name they would read as a moment, not a player. The title picker lists only achievements that give one, and the server refuses the others as a title like an unearned one; one already stored draws nothing. **Badge:** an earned achievement's medal (its icon in the chrome ring of its rank), or for mastery the legend's portrait in the ring of the current rank, as the season showcase draws it; 20 px; its name and requirement show in a tooltip on hover, keyboard focus or tap (inside a link, such as a bracket slot or a match row, on hover only). Without JavaScript it keeps a native `title`.
- **Model:** `players.title_achievement` and `badge_achievement` hold achievement ids, or `mastery:<legend key>` for a legend (no FK: ids are code; a renamed legend keeps its id, pinned in `mastery.spec.ts`). An id no longer in the list draws nothing. Mastery is never stored: the lists that draw cosmetics (`seasonEntries(id, { cosmetics: true })`: standings, schedule, match page, bracket, season player page, API) work it out in one batched read for the players who wear a legend, nobody else's; other callers skip it.
- **Equipping:** owner only, from **Customize profile** on their career page (`?customize` opens it), with a live preview. The fields are native selects listing only what they earned, achievements highest rank first, then ranked legends highest rank first; with JavaScript a picker with medals and a filter stands in for them. The server saves both slots or neither: each must be an achievement the player owns or a legend they hold a rank in, worked out at that moment. Anyone else gets 403. No audit row (not a result change), no organizer moderation. Achievements are never revoked, so equipped achievements stay valid.
- **Where:** career and season player page headers show badge and title. The title also shows where people look: season standings, match rows (schedule, the season page, a player's season page, the top cut's rows on phones) and the two players on a match page, as a small muted line under the name; a player without one keeps a one-line row, and on phones it ends in an ellipsis rather than widening the row. Screen readers hear it right after the name. The badge shows in season standings, the top-cut bracket and the top cut's match rows. The bracket diagram has no room for a title. Everything else (audit, admin, leaderboard) shows plain names, and so do Discord posts. The API sends both on every player object.
- **Opting out:** anyone, logged in or not, can hide every title and badge for themselves with the switch at the foot of a career page. It is a `cosmetics=off` cookie read on the server (like the theme), and CSS does the hiding, so nothing flashes and no page changes what it loads. The owner's Customize preview still shows their picks.
- Name and avatar stay synced from Discord; login never touches cosmetics.
- Erasure clears both; a former player shows a plain name.

## Discord integration

- **v1 (in site):** webhooks, URLs in env vars, one `fetch` per event.
  - results channel: every reported result (an embed: "Alice 2–1 Bob", "Jinx vs Ahri · 🎲 Alice won the roll"); early holiday results when their week is published; top-cut results under their round name ("Quarterfinal 2"), walkovers ("Alice advances (walkover)") and the champion at Finish
  - organizer channel: flags, drops, holiday requests
  - pairings channel: posted by "Publish week N" in admin when `WEBHOOK_PAIRINGS_URL` is set (all rounds of that week), and once more when the top-cut bracket is published: one message, an embed per round, players by display name (a mention in an embed shows as a raw id for members the viewer's client hasn't cached)
  - Every webhook post disables mentions (`allowed_mentions: none`), since names and flag reasons are user text; nothing pings, pairings included.
  - No DMs in v1: UI copy says "posted in Discord", never "notified".
- **Player role sync (in site, no bot repo):** one global Discord role (`PLAYER_ROLE_ID`) marks current players. The site calls Discord REST with a bot token (`DISCORD_BOT_TOKEN`): `PUT`/`DELETE /guilds/{GUILD_ID}/members/{id}/roles/{PLAYER_ROLE_ID}`, one `fetch` per event, skipped when the env vars are unset.
  - A player has the role while entered, not dropped, in a running season (`signup` → `topcut`). Signup, withdraw, removal, drop/undrop, erasure, the season reaching `finished` (after top cut, if any) and season delete re-derive it from the DB, so a stale event can't strip the role from someone still playing.
  - All role calls go through one in-process queue, in event order, one at a time, 10 s timeout each. 429 (after `Retry-After`), 5xx and network errors retry up to twice; other 4xx are final; a 404 on removal (member left) counts as done.
  - A failed call never blocks the league action and is logged; drift is fixed by hand in Discord. No backfill: roles for existing players were filled manually.
  - The app's bot user needs Manage Roles, and its role must sit above the player role.

## Public API

Read-only JSON at `/api/v1` for third parties. The OpenAPI 3.1 spec `src/lib/server/openapi.json` is the consumer docs: served at `/api/v1/openapi.json`, rendered at `/api` by Scalar.

- Anonymous `GET` only: `/api/v1/*` skips the session, so every viewer gets the same answer. `Access-Control-Allow-Origin: *`.
- Endpoints: `/seasons`, `/seasons/{slug}`, `/seasons/{slug}/matches`, `/seasons/{slug}/top-cut`, `/seasons/{slug}/legends`, `/players/{id}` (equipped cosmetics plus earned achievements, newest first; 404 unless the player is in a non-draft, non-deleted season, like the career page). Not exposed: career stats (derivable from the season endpoints), audit log (flag reasons), the Elo leaderboard (organizers only), replay files (they hold full decklists, and publishing consents to the match page, not to bulk download).
- Each match lists its public replay files in `replays`: `{ game, uploadedBy, view, uploadedAt }` per file, by game, then player 1's before player 2's; a game can have two. `view` is `both` when the file shows both players' decks and hands, `uploader` when only the uploader's. Public is the row marker's rule, `replaysPublic(m, publishedRound)` (`src/lib/league/publish.ts`): both players pressed Publish and the match is published. Otherwise `[]`, with no hint that private files exist. An early match isn't in the list at all until its week is published; any future replay endpoint goes through the same helper.
- Visibility is the public pages': no drafts or deleted seasons, published rounds only, the bracket once published, flag state (`open`/`resolved`) but never the reason. Results in unpublished rounds (holiday mode) never appear in standings or legends.
- Players are `{ id, name, former, title, badge }`: no avatars (their URL holds the Discord id), no Discord ids. `title` and `badge` are the equipped cosmetics (`kind, id, name, title, tier, rank, icon, legend`): `kind` is `achievement` or `mastery`; for mastery `rank` is the current one, `legend` its name and `tier` null (`legend` is null for an achievement; `title` is null for an achievement that gives none). Each is `null` when not set or while a worn legend has no rank; an erased player has none.
- Achievement icons are absolute URLs built from the request origin (`ORIGIN` in prod), so a bot can embed them. Nothing earned comes from an unpublished result (award rule above), and `/players/{id}` has no season field, so an award from a season deleted later doesn't leak it.
- Shapes are fixed DTOs in `src/lib/server/api.ts`, separate from page data. v1 only grows; renames or removals mean `/api/v2`.
- Successful responses are cached 60 s; errors are `no-store`. `/api/v1` itself counts as API.
- Contract tests (`src/lib/server/openapi.spec.ts`) hold the spec to the code: real responses validate against it, every object schema is closed, routes match `paths`, and the spec passes the OpenAPI 3.1 meta-schema. A new field fails until it's documented.
- `/api`: `@scalar/api-reference` (exact pin), loaded with `import()` in the browser only, inside the site layout, coloured from Porobound tokens and following `data-theme`. Try-it calls the API on the same origin; no proxy, agent, telemetry or CDN. `<noscript>` links the spec.
- Rate limit: a Cloudflare rule on `league.porobound.com/api/*`, 30 requests / 10 s per IP, block 10 s (`docs/ops.md`).

## Stack

- SvelteKit + `adapter-node`, TypeScript
- SQLite via Drizzle (`better-sqlite3`), migrations via drizzle-kit
- Vitest — unit tests for the pure league logic and for server code against an in-memory database; Playwright — e2e for pages and flows, and the page screenshots in `.shots/`
- Styling: shared styles in `src/lib/styles/porobound.css` (tokens, `pb-` classes) plus page styles in `src/app.css` (see below)

## Visual design

The CSS in the repo is the source of the look; there is no outside design system. A design made in Claude Design is a sketch. Integration rule: **extract, don't paste.**

- Colors, type, spacing → CSS custom properties in `src/lib/styles/porobound.css`.
- Page chrome → `src/routes/+layout.svelte`; repeated pieces (standings table, match card, report form) → Svelte components.
- Theme: dark by default, light by toggle; the system setting is not followed. The choice is a `theme` cookie, not `localStorage`, so the server renders the right theme with no flash.

## Ops

Details and runbooks: `docs/ops.md`.

- Docker on Proxmox, one app container per host (prod and a dev server), SQLite file on a mounted volume.
- Exposed via `cloudflared` sidecar (Cloudflare Tunnel), no open ports. Prod is `league.porobound.com`.
- Nightly `sqlite3 .backup` via cron, encrypted copy off-box (R2); one more backup before every deploy.
- GitHub Actions builds the image → GHCR. A push to `main` moves `:main`, which the dev server runs; the `promote` workflow points `:prod` at a built commit. Each host pulls its tag every 5 minutes (`scripts/deploy.sh`).
- Migrations run on container start.

## Env vars

`DATABASE_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, `GUILD_ID`, `ORGANIZER_ROLE_ID`, `WEBHOOK_RESULTS_URL`, `WEBHOOK_ORGANIZERS_URL`, `WEBHOOK_PAIRINGS_URL`, `DISCORD_BOT_TOKEN`, `PLAYER_ROLE_ID`, `ORIGIN` (adapter-node), `BODY_SIZE_LIMIT` (adapter-node, set in the Dockerfile), `TUNNEL_TOKEN` and `IMAGE_TAG` (compose), `DEV_DISCORD_IDS` (dev data only).
