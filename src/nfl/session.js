// An NFL league's session (nba/session.js hands over to it once the league
// turns out to be NFL): the extension's own Team and Matchup tabs (panel.js),
// the League tab's matchup cards (league.js) and, below them, its standings
// (standings.js) or, in a chopped league, its chopping block (chop.js),
// Optimize lineup (optimize.js) and the Players tab's Last 5 column
// (players.js). Sleeper's own Team component reads and saves the lineup
// (page-hook.js).
//   nflSession(leagueId, page, api, league, nav) -> { attach, show, destroy, refresh }
// A chopped league gives the sidebar (nav.js) its numbers for the week on now.
(globalThis.SNP ||= {}).nflSession = (leagueId, initialPage, api, league, nav = null) => {
  const { bridge, loaders, model, nflPanel, nflOptimize, nflLeague, nflChop, nflStandings, nflPlayers } = globalThis.SNP;
  const info = { currentWeek: null, tiers: null }; // the week on now and the league's score colors
  // The Team tab's lineup as Sleeper's Team component holds it; without `full`, only whether it's yours to edit.
  const lineup = (full) => bridge.ask('snp:nfl-lineup', { leagueId, full });
  // Saves starters through Sleeper's Team component: { ok, error }.
  const nflSave = (detail) => bridge.call('snp:nfl-lineup-save', { leagueId, ...detail });
  // Saves IR the same way: { ok, error, reserve, players }.
  const nflSaveReserve = (detail) => bridge.call('snp:nfl-reserve-save', { leagueId, ...detail });
  // The tab's handlers go first, so an Escape that closes the dialog doesn't also cancel a swap under it.
  const chopped = model.isChopped(league);
  let optimizer = null;
  const panel = nflPanel({
    leagueId, api, league, info, lineup, nflSave, nflSaveReserve, openDialog: () => optimizer.open(), dialogOpen: () => optimizer.isOpen(),
    livePages: chopped ? ['league'] : [],
    // The OPTIMIZE button in Sleeper's header follows the week the compact tab shows.
    onUpdate: () => { (chop ?? standings).refresh(); leagueCards.refresh(); optimizer?.attachButton(page); },
  });
  const chop = chopped ? nflChop({ info, panel }) : null;
  const standings = chopped ? null : nflStandings({ info, panel });
  if (chopped) nav?.feed(leagueId, () => (info.currentWeek == null ? null : panel.weekView(info.currentWeek)));
  // The compact Team tab on a week ahead of the one Sleeper's component edits: that week's lineup, from the panel.
  const optimizeLineup = (full) => {
    const l = panel.aheadLineup() ?? lineup(full);
    return l?.reserve ? { ...l, irBlocked: model.illegalReserve(Object.keys(l.reserve), l.reserve, league.settings) } : l;
  };
  optimizer = nflOptimize({
    lineup: optimizeLineup, nflSave, notify: (text) => panel.notify(text),
    saved: (l, starters) => panel.applySaved(l.rosterId, l.round, starters),
  });
  const leagueCards = nflLeague(league, { weekView: panel.weekView, currentWeek: () => info.currentWeek, openTeam: panel.openTeam, rosterOf: panel.rosterOf, myRosterId: panel.myRosterId });
  const playersTab = nflPlayers({ api, league, info });
  let page = initialPage;
  let destroyed = false;
  let frame = 0;

  async function load() {
    const now = await api.get('/v1/state/nfl');
    // Sleeper's `week` moves on once the last game is over (Tuesday), while `display_week` still
    // shows the finished one; its Team tab edits the later, so the panel opens there too.
    // A past season's league is on its last week instead, so its weeks read as played.
    info.currentWeek = model.pastSeasonWeek(league, now) ?? (Math.max(Number(now.week) || 0, Number(now.display_week) || 0) || 1);
    info.tiers = await loaders.loadTiers(api, league, info.currentWeek).catch((err) => {
      globalThis.SNP.shared.report('warn', '[sleeper-nfl] score colors unavailable', err);
      return null;
    });
    if (destroyed) return;
    document.documentElement.dataset.snpPlayersLeague = leagueId;
    // The Players tab's columns can go in now (page-hook.js).
    bridge.tell('snp:players-ready', { leagueId });
    await panel.load();
  }

  function attachNow() {
    if (destroyed) return;
    leagueCards.attach(page);
    chop?.attach(page);
    standings?.attach(page);
    panel.attach();
    optimizer.attachButton(page);
  }
  // Sleeper re-renders its tabs and header now and then, so this follows
  // every page change, once a frame at most: each pass reads Sleeper's Team
  // component and League leagueCards.
  function attach() {
    if (frame || destroyed) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      attachNow();
    });
  }

  function show(next) {
    page = next;
    panel.show(next);
    if (next !== 'team') optimizer.close();
    if (next !== 'league') leagueCards.close();
    attach();
  }

  function destroy() {
    destroyed = true;
    cancelAnimationFrame(frame);
    playersTab.destroy();
    leagueCards.destroy();
    chop?.destroy();
    standings?.destroy();
    optimizer.destroy();
    panel.destroy();
    if (document.documentElement.dataset.snpPlayersLeague === leagueId) delete document.documentElement.dataset.snpPlayersLeague;
  }

  panel.show(page);
  // Sleeper's tab goes out of sight as soon as the league is known to be NFL.
  attachNow();
  load().catch(panel.fail);
  return { attach, show, destroy, refresh: panel.refresh };
};
