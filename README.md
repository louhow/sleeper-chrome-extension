# Unofficial Tools for Sleeper

> [!WARNING]
> **This is an UNOFFICIAL extension.**
> It is not made, endorsed or supported by Sleeper, and is not affiliated with Sleeper in any way.
> It uses the same endpoints as Sleeper's own apps, which can change or break without notice.
> For help with Sleeper itself, contact Sleeper; for this extension, open an issue here.

Chrome extension (MV3) that fills in what Sleeper's website leaves out, across sports.

## Privacy

Everything runs locally in your browser.
There is no server: the extension talks to Sleeper, the same way Sleeper's own site does (and to ESPN for one thing, below).
It calls `api.sleeper.app` and `sleeper.com` for league data, and loads users' avatars from Sleeper's image CDN (`sleepercdn.com`).
Its own views draw an outline for every player and the sport's ball for every team, not real headshots or logos.
The one exception: the player cards' real-life draft and contract, which Sleeper doesn't have, come from ESPN's public API (`site.web.api.espn.com`, `sports.core.api.espn.com`). Opening a card sends ESPN that player's name, nothing about you or your league; the answers are kept in your browser (a draft for good, a contract for a day).
No data is sent to the author, we never see your data.
Full policy: [PRIVACY.md](PRIVACY.md).

## Install

1. Clone the repo: `git clone https://github.com/louhow/sleeper-chrome-extension.git`
2. Open `chrome://extensions` and turn on Developer mode.
3. Click "Load unpacked" and pick the cloned directory.
4. Visit your league on `https://sleeper.com` while logged in (for NBA, the `/team` or `/matchup` tab).

To update, `git pull`, hit the reload icon on the extension card, and refresh the Sleeper tab.

## Features

**NBA**
- Team tab: roster, each player's last finished game as a box score under their name, weekly game strips that show what's locked, still lockable (only games the player started) or past locking, tinted by score (lock right from the cell), a player whose game is on now lit red, projections, lineup swaps (a move that takes a score out of your lineup asks first, as Sleeper's app does), taxi and IR moves, draft picks.
- Weeks ahead: the week picker goes forward, and your lineup for an upcoming week is yours to set there, as in Sleeper's mobile app; it saves to that week.
- Playoff weeks: the week picker marks a playoff week "Playoffs", with its round (quarterfinals, semifinals, final) on hover, by the league's own rules; on an upcoming week, for the teams that make it.
- Matchup tab: both lineups slot by slot, win probability, Lock-In status, a player whose game is on now lit red.
- League tab: every matchup of the week, styled like the Matchup tab; click one to open it, or a team to see its roster.
- Standings on the League tab (NBA and NFL): rank, record, PF, PA, Max PF and waiver, sortable by any column, with the playoff line under the last playoff spot by the league's own rules and, as on the mobile app, a mark on each team that has clinched the no. 1 seed, a bye or the playoffs, or is out of the winners bracket; Sleeper's "League is full" teams list is gone.
- Past seasons: a league from an earlier season opens on its last week, with every week's points.
- Recent Activity on the League tab: a player's name opens the extension's player card instead of Sleeper's popup.
- League median, in leagues that play one: the week's median score (now and projected) at the top of the League tab, and a medallion on every team over it now, solid once it's likely to stay over and gold once it's won.
- Points and projections follow the games: the week's stats are read again while a game is on.
- Sidebar: each NBA league shows your matchup this week under its name (both teams, points and projections), as Sleeper does for NFL.
- Sidebar win bars: every NBA and NFL league's line gets your chance to win under the scores, green ahead and red behind, as on the mobile app's home screen; a chopped league shows your rank and safe %.
- Team picker: every team with its avatar, A to Z, a "My team" shortcut, and team links from the Matchup and League tabs; on the Matchup tab it picks a matchup (both teams).
- Healthy player stuck on IR: a red banner says so, and the only moves left take them off IR (to an open bench spot or swapped with an IR-eligible player); Optimize lineup stays off until they're out (Sleeper's API doesn't enforce this, its apps do).
- NFL Team tab: IR and open bench spots are editable like on NBA.
- NFL Team tab: an add, drop or IR move made on Sleeper's own pages shows without a reload.
- Optimize lineup (on the Team and Matchup tabs, for the week shown, upcoming weeks included): recommends which finished games to lock in and the best starters for the next day of games, slot by slot in your lineup's order, each with its lock score, projection, best projection left (Proj) and a small chart of their last games' scores; apply one row or all of them.
- Waiver bids and free-agent adds from Sleeper's own W and ADD buttons, plus your pending claims.
- Players tab: remembers your last view; the week dropdown marks the current week "(Current)" and lists it first too; a week strip per player (games played in their score's color, games left, scores on hover); a team picker to scan any roster; team avatars on rostered players; in Stats, a week's Avg (with games played) / Best / Worst game and an optional Shooting group (FGM, FGA, 3PA, FTM, FTA). Searching by name also finds players Sleeper's list leaves out for lacking a projection (a two-way player, say).
- Player card: bio, game logs, career, news, transaction history (a trade shows both sides, players open their card, a traded pick shows the player it became; a drafted row names the team the pick came from when it was traded).
- NFL player card: a trade in its transaction history shows both sides, players open their card, a traded pick shows the player it became.
- Admin tools (off unless `?snp-admin=1`): what-if scoring on the Team and Matchup tabs and player card, adminFPTS and adminDelta columns on the Players tab.

**NFL**
- Team tab, compact like the NBA one: a row per player (game, live clock and score, stat line, start and rostered %, points in their score color; a player whose game is on now is lit red, on the Matchup tab too), any team from the picker, lineup swaps from the slot badges, Optimize lineup in the toolbar (on the Matchup tab too, which opens your Team tab for it). Sleeper's own tab is a click away (⇄). A player's name opens Sleeper's player card.
- Weeks ahead: the week picker goes past the week Sleeper's tab is on, and your lineup for an upcoming week is yours to set and to Optimize there, as in Sleeper's mobile app; it saves to that week.
- Playoff weeks: the week picker marks a playoff week "Playoffs", with its round (quarterfinals, semifinals, final) on hover, by the league's own rules; on an upcoming week, for the teams that make it.
- Matchup tab: the League tab's matchup card on top (a team opens on the Team tab), both lineups slot by slot with the game and box score under each player, muted as on Sleeper's own tab; the picker picks a matchup.
- AutoSub: tap a starter, then "Set an AutoSub" to name the bench player who takes their spot if they don't play; a chip on the row takes it off.
- Optimize lineup, slot by slot like the NBA one; apply one row or all of them.
- League tab matchups drawn like the NBA ones, with Sleeper's own live numbers; a click opens the matchup in a full-size dialog laid out like the Matchup tab, instead of Sleeper's small modal.
- League median on the League tab and medallions on the Matchup and League tabs, as on NBA.
- Chopped leagues:
  - League tab: the Chopping Block as Sleeper's app shows it (your safe %, every team in the chop zone, danger or safe, with its FAAB left) and the Graveyard, with halos and devil's horns.
  - Team tab: avg points, FAAB and safe % on the team card.
  - Players tab: a red axe on each chopped player still on waivers; the Chopped filter shows only those, as the app does.
- Players tab: a Last 5 column (the last five weeks played, a mark each in its score's color, scores on hover; sorts by points per game), a team picker, team avatars on rostered players.

**Premier League (EPL)**
- Match, Team, Players and League tabs in place of Sleeper's "not supported on web yet" page.
- Lineup swaps with formations, IR moves, Optimize lineup.
- Free-agent adds, waiver bids and drops.
- Players tab: a Last 5 column (the last five gameweeks, a mark each in its score's color, opponent and points on hover; sorts by points per match).
- Player card with next match, projections, game log, career (each season's club) and history.

**All sports**
- Player cards (NBA, and Sleeper's own NFL card): the player's real-life draft (year, round, pick, team) and contract (when he's a free agent, years left, this season's pay, since when), from ESPN, beside Exp. A pick fades as the years pass, and a contract's last year is flagged.
- Score colors (green, yellow, red) from the league's own games: the thirds of its starters' recent scores, per position in NFL.
- Trend tab: players your league has no starting slot for (a defense or kicker in a league without one) are left out.
- Each league opens on the tab you were last on in it when you switch leagues in the sidebar.
- Settings: the gear in Sleeper's sidebar opens the extension's settings (a switch for the NFL pages and tools, so Sleeper's own show instead; a Switch button for Sleeper's new beta site, in place of the "Try the new beta" card in the sidebar), with Sleeper's account settings a button away.
- Chat: hovering a message's emoji reactions no longer shifts the chat around, and who reacted shows in full.
- Chat: compact messages, free agent and waiver moves (one line a player) and weekly reports, about half the height.
- Chat: trades written out as on Sleeper's mobile app, each team and everything it gets, with no VIEW to click.
- Chat: paste an image from the clipboard (Cmd/Ctrl+V) to send it, as you could only drag one in before.
- My Waivers dialog: each pending claim two lines, its clear time and bid once on the add's line, so more than twice as many claims fit before it scrolls.
- Debug button (`{ }` in the toolbar, its tooltip says what it is): a log of every call the extension makes, with status, timing, size and a JSON preview.

Details: [docs/DETAILS.md](docs/DETAILS.md) (NBA and NFL) and [docs/EPL.md](docs/EPL.md) (Premier League).

## License

[MIT](LICENSE)
