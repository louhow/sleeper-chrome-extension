# Premier League (EPL)

Sleeper's website shows only "Fantasy CLUBSOCCER:EPL not supported on web yet" for Premier League leagues (`sleeper.com/leagues/<id>`).
The extension fills that page with the mobile app's tabs.

## What it shows

- **Match**: your matchup for the week, win probability, points and projections, starters side by side by slot, then bench and injured reserve.
- **Team**: your lineup with its formation (3-4-3 and so on), each player's next match, projected and actual points, start and rostered percentages.
  Tap a position badge, then a highlighted player, to swap them.
  Move injured players to IR.
  An Optimize button proposes the best projected lineup and saves it once you confirm.
- **Players**: available players, trending adds and drops, season leaders, your team, and search, filtered by position.
  Add free agents, place waiver bids (with FAAB) and drop players, with the same roster and budget checks Sleeper's own dialog makes.
  A Last 5 column shows each player's last five gameweeks, a mark each: colored by the gameweek's points (both matches of a double gameweek add up), gray when the player didn't play, faint when the club had no match.
  Hovering a mark shows the gameweek, the opponent and the points, and the player's points per match over those gameweeks; tapping the column's header sorts by that.
  The gameweeks run through the one on now once a match in it has kicked off.
  Score colors are the thirds of the rostered players' gameweeks over the same five, per position (Sleeper's public matchups, which NBA and NFL take them from, answer 404 for EPL).
- **League**: every matchup this week, the standings table and the week's transactions.
  Sleeper's Premier League leagues have no playoffs (`playoff_week_start` is 0, whatever `playoff_teams` says), so the standings draw no playoff line and the week picker marks no week; one whose rules were changed to have them gets the same line as NBA and NFL, and their "Playoffs" pill on its playoff weeks.
- **Player card**: bio, next match, projections for the coming gameweeks, news, a per-match game log with heat-shaded stats, career totals with the club (or clubs, in order) each season and the player's transaction history in your league.
- **API**: a log of every call the extension makes, with timing, size and a JSON preview.

The panel replaces the "not supported on web yet" placeholder and only mounts for `clubsoccer:epl` leagues.
If Sleeper's page has no placeholder to fill, it opens as a floating panel instead.
Like the NBA tabs, it stays blank until the league and the week have loaded.
If Sleeper turns down the page's login, it shows how to log back in instead of the logged-out view.

## How it works

The EPL code lives in `src/epl/` under its own namespace (`globalThis.SEP`) and its own content-script entry in `manifest.json`, loaded after the NBA and NFL entry (`globalThis.SNP`).
It reads off `SNP` where the rule or helper is the same for every sport:

- the API client (`src/api.js`);
- the lineup solver, win probability, game state, where a lineup saves, claim checks and standings ranks (`SNP.model`);
- escaping, number, team, date and player helpers, the player card's stat-table helpers, the loading and error messages, the API tab and the log-back-in message (`SNP.ui`);
- loading players, rosters, who is logged in and matchup legs, and league users (`SNP.loaders`);
- save notices (`SNP.shared.flasher`).

It never changes `SNP` or the NBA and NFL pages.

The NBA and NFL entry reads every league's sport first and publishes it on the page as `html[data-snp-league-sport]` (`<league id>:<sport>`).
The panel waits for that attribute to name the league as `clubsoccer:epl` before it mounts, so it never touches another sport's page.

- `src/epl/scoring.js`: fantasy points from a Sleeper soccer stat line.
  Soccer scoring is keyed by position and stat (`pos_m_g` is a midfielder's goals) and Sleeper's stat rows carry the same keys, so points are a weighted sum.
  Checked against Sleeper's own `pts_std` for standard-scoring leagues.
- `src/epl/model.js`: pure rules.
  Matches per gameweek (a club can play twice), weekly totals, the Players tab's Last 5 (`recentWeeks`, `recentForm`, `recentMarks`; score colors by `SNP.model.scoreTiers` and `scoreTier`), which positions each slot accepts (`FM_FLEX` takes F or M, and so on), lineup and IR moves, formations, the lineup optimizer, standings, club form and a best guess at waiver status.
  The optimizer is `SNP.model.solveLineup` given soccer's slot rules; like NBA and NFL it never leaves a slot empty to dodge a negative projection.
  Sleeper's win-probability formula and the FAAB and roster-room checks for claims come from `SNP.model` too.
- `src/epl/ui.js`: shared render helpers and the resolved lineup for a roster and week.
- `src/epl/team-view.js`, `matchup-view.js`, `league-view.js`, `players-view.js`, `card-view.js`, `dialogs-view.js`, `panel-view.js` (the shell and tab switch): pure state -> HTML render functions, as in `src/nba/` and `src/nfl/`.
- `src/epl/content.js`: one session per league (survives Sleeper's in-page navigation), data loading, saves and events.
  Renders into a shadow root in place of Sleeper's placeholder; dialogs render in a separate page-level host.
- `src/epl/panel.css`: the panel's own styles, inlined into each shadow root after `src/base.css` (the tokens and widgets it shares with the NBA and NFL panel, such as dialogs, notices, the bid form and the API calls tab).

### Formations

Sleeper's soccer lineups have fixed slots (F, M, M, M, D, D, D, GK in a typical league) plus flex slots (`FM_FLEX`, `MD_FLEX`, `FMD_FLEX`).
The app shows that as a formation such as 3-4-3 and saves the choice in the roster's metadata.
The extension labels each flex slot to match the saved formation for the week when there is one, else by the player in it, and shows the resulting formation next to the lineup.
Any player a flex slot accepts can be moved into it; the formation changes with the players you pick.

## API calls

| Call | Used for |
| --- | --- |
| `GET /v1/league/<id>`, `/users`, `/rosters`, `/transactions/<week>` | League settings and scoring, team names, rosters, the week's moves |
| `GET /v1/state/clubsoccer:epl` | Current gameweek |
| `GET /v1/players/clubsoccer:epl` | Names, clubs, positions, injuries (~2.3 MB, cached 12h) |
| `GET /schedule/clubsoccer:epl/regular/<season>` | Every gameweek's fixtures (last week of the season, fallback for kickoff data) |
| `GET /projections/clubsoccer:epl/<season>/<week>`, `/stats/...` | Per-match projected and actual stats, scored with the league's settings; the Players tab's Last 5 reads `/stats/...` for its five gameweeks, once each |
| `GET /players/clubsoccer:epl/research/regular/<season>/<week>` | Rostered and start percentages |
| `GET /v1/players/clubsoccer:epl/trending/add`, `/drop` | Trending players |
| `GET /stats/clubsoccer:epl/<season>` | Season totals for Leaders and the FPTS column |
| `GET /players/clubsoccer:epl/<id>`, `/stats/clubsoccer:epl/player/<id>?grouping=week`, `/projections/...` | Player card: bio, game log, career (a season's total carries no club, so each season's clubs come from its per-week rows; a past season's `/schedule` names a club since relegated) |
| `POST sleeper.com/graphql` `scores`, `roster_standings`, `get_player_news` | Kickoff times and match status, standings rank, news |
| `POST sleeper.com/graphql` (logged in) `me`, `league_rosters`, `matchup_legs`, `league_transactions_filtered`, `league_transactions_by_player` | Who you are, live rosters, matchup pairings and Sleeper's own points, pending claims, player history |
| `POST sleeper.com/graphql` (logged in) `update_matchup_leg`, `roster_update_starters`, `roster_update_reserve` | Saving a lineup (in season it lives on the week's matchup leg) and IR moves |
| `POST sleeper.com/graphql` (logged in) `league_create_transaction`, `submit_waiver_claim`, `update_waiver_claim`, `cancel_waiver_claim` | Adds, drops, waiver bids and pending claims |

Sleeper's public `/v1/league/<id>/matchups/<week>` endpoint answers 404 for EPL leagues, so matchup pairings and Sleeper's own weekly totals come from the logged-in `matchup_legs` query.
Logged out, the Match and League tabs show lineups but no pairings.

## Known limits

- The app's formation picker (4-5-1, 3-4-3, ...) isn't reproduced as a control; the formation follows the players you put in the flex slots.
- Whether an unrostered player is on waivers or a free agent is a best guess (dropped within the league's waiver clear days, or their club has kicked off this week).
  The add dialog lets you switch between a free-agent add and a waiver claim, and Sleeper has the final say.
- Trades are not supported; use the app.
- Stat labels in the game log and card (KP, DRB, and so on) are the extension's reading of Sleeper's stat keys.

## Development

Unit tests: `test/unit/epl-model.test.js`, `test/unit/epl-ui.test.js`, `test/unit/epl-players-view.test.js` and `test/unit/epl-card-view.test.js` (run with `npm test`), loaded by `loadSep` in `test/unit/load.js`.
The end-to-end suite checks that the panel never mounts on an NBA league page; there is no end-to-end test of the panel itself yet.

`test/epl/harness.html` is a stand-in for Sleeper's EPL league page.
It loads the content scripts listed in `manifest.json` and stands in for the core's sport attribute.
Serve the repository root and open it:

```bash
python3 -m http.server 50030 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:50030/test/epl/harness.html` (add `?league=<id>` for another league).
Public API calls go to Sleeper live; there is no session, so logged-in features show their logged-out state.
