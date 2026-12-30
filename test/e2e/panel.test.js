// Loads the unpacked extension into headless Chromium. sleeper.com redirects logged-out
// visitors away from league pages, so the page document is a stand-in that mirrors the
// markup of Sleeper's empty NBA Team tab; API calls stay live.
import { test as register, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const EXT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = fileURLToPath(new URL('../../test-results/', import.meta.url));
const LEAGUE = process.env.SLEEPER_LEAGUE_ID || '1374952493246611456';
const TEAM_URL = `https://sleeper.com/leagues/${LEAGUE}/team`;
const MATCHUP_URL = `https://sleeper.com/leagues/${LEAGUE}/matchup`;
const PLAYERS_URL = `https://sleeper.com/leagues/${LEAGUE}/players`;
// `npm run test:e2e` runs this file in several processes at once (test/e2e/run.js), each with its own
// browser and its own share of the tests (E2E_SHARD=i/n). A test that carries on from the page the one
// before it left (no page.goto of its own) is listed in CONTINUES: it stays in that test's chain, and a
// chain always runs whole, in order, in one shard. The slowest chains are spread first, the rest take
// turns. Run by hand, with no E2E_SHARD, it runs every test.
const [SHARD, SHARDS] = (process.env.E2E_SHARD || '0/1').split('/').map(Number);
const SLOW = [/^player card: clicking/, /^optimize lineup: proposes/, /^a week ahead/];
const CONTINUES = [/^shows starters with a full week/, /^team picker: every team/, /^week navigation loads/, /^logs every API call/,
  /^unmounts on other league/, /^logged in: a refused save/, /^logged in: the API log tags/, /^matchup: switching to Team/,
  /^IR: Out players/, /^NFL players tab: a Last 5/, /^NFL team tab, logged in: a week ahead/, /^NFL team tab: a healthy player/,
  /^the Premier League panel never/, /^chat: hovering an emoji/, /^waivers: the Team tab lists pending/,
  /^NFL team tab, logged in: your lineup swaps/];
let chain = -1;
let turn = SLOW.length;
let chainShard = 0;
const test = (name, fn) => {
  if (chain < 0 || !CONTINUES.some((re) => re.test(name))) {
    chain++;
    const slow = SLOW.findIndex((re) => re.test(name));
    chainShard = (slow >= 0 ? slow : turn++) % SHARDS;
  }
  if (chainShard === SHARD) register(name, fn);
};
const panel = (sel = '') => `#sleeper-nba-panel ${sel}`;
const dialog = (sel = '') => `#sleeper-nba-dialog ${sel}`;

// Same structure, classes and sizes as the logged-in page (inspected 2026-10-19).
const TEAM_TAB = `<!doctype html><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(16, 33, 49); font-family: Lato, Arial, sans-serif; color: #fff; }
  .center-panel { position: absolute; left: 264px; top: 100px; width: 800px; height: 698px; display: flex; flex-direction: column; overflow: hidden; background: rgba(58, 70, 91, .5); border-radius: 16px; }
  .league-panel { display: flex; flex-direction: column; height: 696px; overflow: hidden; }
  .league-panel-tabs-wrapper { height: 696px; }
  .postdraft-panel { display: flex; flex-direction: column; height: 696px; }
  .center-tab-selector { display: flex; gap: 16px; height: 40px; padding: 24px; }
  .center-tab-selector div { padding: 10px 16px; border-radius: 10px; background: #3a3f4b; color: #f6b26b; font-weight: 800; }
  .center-tab-selector .selected { background: #f6b26b; color: #1a2233; }
  .empty-panel-container { display: flex; flex-direction: column; align-items: center; height: 242px; }
  .footer { position: absolute; bottom: 0; left: 0; right: 0; height: 95px; text-align: center; }
</style>
<template id="app"><div class="center-panel"><div class="league-panel"><div class="league-panel-tabs-wrapper"><div class="postdraft-panel">
  <div class="center-tab-selector"><div class="item-tab">MATCHUP</div><div class="item-tab selected">TEAM</div><div class="item-tab">LEAGUE</div><div class="item-tab">PLAYERS</div></div>
  <div><div class="empty-panel-container"><p>Team panel not yet available for NBA fantasy.</p><p>Please use the Sleeper mobile app</p><div class="footer">Responsible Play</div></div></div>
</div></div></div></div></template>
<script>
  // Like Sleeper's React app: the tab (and its placeholder) render after load.
  setTimeout(() => document.body.append(document.getElementById('app').content.cloneNode(true)), 150);
</script>`;
test('player card: opens from the League tab\'s Recent Activity instead of Sleeper\'s popup', async () => {
  documentBody = LOGGED_OUT;
  const [added, dropped] = await freeAgents(2);
  const [a, d] = [added, dropped].map((p) => ({ ...p, first: p.name.split(' ')[0], last: p.name.split(' ').slice(1).join(' ') }));
  const short = (p) => `${p.first[0]}. ${p.last}`;
  documentBody = `<!doctype html><title>Sleeper</title><script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>
<body style="margin:0;background:rgb(16,33,49);color:#fff"><div class="league-activity"><div class="league-activity-item"><div class="transactions">
<div class="add-player"><div class="name">${short(a)} </div></div><div class="drop-player"><div class="name">${short(d)} </div></div></div></div></div>
<script>
  window.__sleeperPopups = 0;
  document.addEventListener('click', (e) => { if (e.target.closest('.add-player, .drop-player')) window.__sleeperPopups++; });
  const fiber = (props, depth) => (depth ? { memoizedProps: {}, return: fiber(props, depth - 1) } : { memoizedProps: props });
  const props = { transaction: { type: 'waiver', adds: { '${a.id}': 1 }, drops: { '${d.id}': 1 } }, playersMap: {
    '${a.id}': { first_name: '${a.first}', last_name: '${a.last}' }, '${d.id}': { first_name: '${d.first}', last_name: '${d.last}' } } };
  for (const row of document.querySelectorAll('.add-player, .drop-player')) row.__reactInternalInstance$test = fiber(props, 3);
</script></body>`;
  await page.goto(`https://sleeper.com/leagues/${LEAGUE}/league`);
  await page.waitForFunction((id) => document.documentElement.dataset.snpNbaLeague === id, LEAGUE, { timeout: 30000 });
  for (const [selector, p] of [['.add-player', a], ['.drop-player', d]]) {
    await page.locator(selector).click();
    await page.locator(dialog('h2.pc-name')).filter({ hasText: p.name }).waitFor({ timeout: 30000 });
    await page.keyboard.press('Escape');
    await page.locator(dialog('.pc')).waitFor({ state: 'detached' });
  }
  assert.equal(await page.evaluate(() => window.__sleeperPopups), 0, "Sleeper's own popup never opens");
  documentBody = LOGGED_OUT;
});

// Sleeper's NBA League tab: its own content (the teams list) in .league-tab-container,
// which the week's matchups go on top of. Its MATCHUP tab routes like Sleeper's
// router does, and the Matchup tab shows the placeholder the panel fills.
const LEAGUE_TAB = TEAM_TAB.replace('<template id="app">', `<template id="league"><div class="center-panel"><div class="league-panel"><div class="league-panel-tabs-wrapper"><div class="postdraft-panel">
  <div class="center-tab-selector"><div class="item-tab">MATCHUP</div><div class="item-tab">TEAM</div><div class="item-tab selected">LEAGUE</div><div class="item-tab">PLAYERS</div></div>
  <div class="scrollbar-container" style="flex: 1; overflow: auto"><div class="league-tab-container"><div class="panel-row"><div class="league-members-container"><div class="header"><div>Team</div><div class="text">League is full</div></div></div></div></div></div>
</div></div></div></div></template>
<template id="app">`).replace("setTimeout(() => document.body.append(document.getElementById('app').content.cloneNode(true)), 150);", `setTimeout(() => {
    const onLeague = /\\/league$/.test(location.pathname);
    document.body.append(document.getElementById(onLeague ? 'league' : 'app').content.cloneNode(true));
  }, 150);
  // Sleeper's tabs route: Matchup and Team show the placeholder the panel fills, League its own content.
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.item-tab');
    const page = tab && { MATCHUP: 'matchup', TEAM: 'team', LEAGUE: 'league' }[tab.__reactFiber$test?.key ?? tab.textContent];
    if (!page) return;
    history.pushState({}, '', location.pathname.replace(/[a-z]+$/, page));
    document.querySelector('.center-panel').replaceWith(document.getElementById(page === 'league' ? 'league' : 'app').content.cloneNode(true));
  });`);
const FAKE_TOKEN = 'e2e-fake-session-token';
const LOGGED_IN = TEAM_TAB.replace('<title>Sleeper</title>', `<title>Sleeper</title><script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>`);
const LOGGED_OUT = TEAM_TAB.replace('<title>Sleeper</title>', "<title>Sleeper</title><script>localStorage.removeItem('token')</script>");
const NO_PLACEHOLDER = '<!doctype html><title>Sleeper</title><body style="margin:0;background:rgb(16,33,49)"></body>';

// Sleeper's Players tab, reduced to what the extension touches: rows with W (waiver)
// and ADD buttons whose React props carry the player id and waiver status, and
// Sleeper's own click handler, which for NBA only shows a "not yet available" toast.
const playersTab = (rows) => `<!doctype html><title>Sleeper</title>
<script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>
<style>
  body { margin: 0; background: rgb(16, 33, 49); font-family: Lato, Arial, sans-serif; color: #fff; }
  .row { display: flex; align-items: center; gap: 12px; padding: 10px 24px; }
  .player-action-button { padding: 8px 10px; border-radius: 50%; background: #2a3346; cursor: pointer; }
</style>
<div id="list"></div>
<script>
  window.__sleeperToasts = 0;
  window.__sleeperCards = 0;
  // React 16 delegates at the document, after any capture listener on the window.
  document.addEventListener('click', (e) => {
    if (e.target.closest('.player-action-button')) window.__sleeperToasts++;
    if (e.target.closest('.player-meta-container, .player-details')) window.__sleeperCards++;
  });
  // React 16 internals: a fiber chain whose props sit a few fibers up from the element.
  const fiber = (props, depth) => (depth ? { memoizedProps: {}, return: fiber(props, depth - 1) } : { memoizedProps: props });
  for (const p of ${JSON.stringify(rows)}) {
    const row = document.createElement('div');
    row.className = 'row';
    const button = document.createElement('div');
    button.className = 'link-button player-action-button ' + (p.status === 'waiver' ? 'waiver' : 'add');
    button.dataset.player = p.id;
    button.innerHTML = '<span class="button-text">' + (p.status === 'waiver' ? 'W' : 'ADD') + '</span>';
    // The action component's props sit two fibers up; the row's (with the player) three.
    button.__reactInternalInstance$test = fiber({ playerId: p.id, waiverStatus: { status: p.status } }, 2);
    const meta = document.createElement('div');
    meta.className = p.trend ? 'player-details' : 'player-meta-container';
    meta.textContent = p.name;
    meta.__reactInternalInstance$test = fiber({ player: { player_id: p.id } }, 3);
    if (p.trend) {
      row.className = 'trending-list-item';
      row.append(meta);
    } else {
      row.append(button, meta);
    }
    document.getElementById('list').append(row);
  }
</script>`;

// Sleeper's NBA Players table (inspected 2026-10-22), reduced to its stateful
// component: per-player stats keyed by stat (`playerStatsMap`, with FPTS already
// scored as fpts_proj), the stat columns (`statKeys`), headers that toggle the
// sort, and a position filter. Its list component gets the filtered players,
// and each row component its player, as React props. Cells show a stat per game, as Sleeper's do.
// `state` overrides the table's state, e.g. Stats for a week: { statType: 'stat', statInterval: 1 }.
const playersTable = (players, state = {}, props = {}) => `<!doctype html><meta charset="utf-8"><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(16, 33, 49); font-family: Lato, Arial, sans-serif; color: #fff; }
  .integration-players-panel { position: absolute; left: 264px; top: 100px; width: 798px; }
  .stat-key-header, .player-list-item { display: flex; gap: 8px; padding: 10px 24px; }
  .stat-key-header { padding-left: 184px; }
  .integration-players-panel .stat-key-header { padding-left: 176px; }
  .player-list-item { width: 796px; overflow: hidden; box-sizing: border-box; padding: 0; gap: 0; }
  .owner-cell { flex: 0 0 32px; margin-left: 9px; }
  .player-meta-container { flex: 0 1 auto; min-width: 90px; white-space: nowrap; overflow: hidden; }
  .label, .cell { display: flex; align-items: center; flex: 0 0 60px; margin: 0 2px; cursor: pointer; font-size: 12px; }
  .cell { justify-content: center; }
  .stat-key-header { gap: 0; padding-top: 0; padding-bottom: 0; }
  .label span { text-transform: uppercase; }
  /* Sleeper's labels are 25px: 16px of text over 9px of padding. */
  .stat-key-header > .label { height: 16px; padding-bottom: 9px; line-height: 16px; }
  .name { width: 160px; }
  .filters button { margin: 0 4px 8px 24px; }
  .filter-row { display: flex; align-items: center; gap: 8px; margin: 0 0 8px 24px; }
  .header-top { display: flex; align-items: center; width: 750px; height: 48px; margin-left: 24px; }
  .header-top button { margin: 0 4px 0 0; }
  .player-search-wrapper { margin-left: 8px; }
  .player-search { width: 160px; height: 32px; border-radius: 20px; background: rgb(32, 38, 53); }
  .player-search input { width: 120px; height: 32px; padding-left: 8px; border: 0; background: none; color: #fff; }
  .name { font-weight: 700; }
  .owner { display: flex; gap: 4px; font-size: 9px; }
  .owner i { color: rgb(88, 167, 255); }
  .custom-checkbox-item { display: flex; align-items: center; }
  .custom-checkbox-item .meta { width: 0; margin-left: 10px; }
  .filter-item { display: flex; align-items: center; gap: 6px; }
  .custom-checkbox { width: 14px; height: 14px; border: 1px solid #888; border-radius: 3px; }
  .custom-checkbox.checked { background: #f5b469; }
  /* Sleeper's header is 42px, its labels the bottom 25px. */
  .table-header { height: 42px; padding-top: 16px; box-sizing: border-box; }
  .table-header:has(.section-header) { height: 58px; padding-top: 12px; }
  /* Sleeper's NFL rows: 52px, a position line and a game line under the name; its game line
     is inline-block while its red-zone mark is a flex box, which drops the mark onto a line of its own. */
  .player-list-item.nfl { height: 52px; align-items: center; }
  .player-list-item.nfl .name-container { font-size: 11px; }
  .player-list-item.nfl .name { font-size: 12px; line-height: 12px; }
  .player-list-item.nfl .position-container { font-size: 9px; line-height: 12px; }
  .player-list-item.nfl .game-schedule-live-description { display: inline-block; overflow: hidden; white-space: nowrap; font-size: 11px; min-height: 11px; opacity: 0.6; }
  .player-list-item.nfl .game-schedule-live-description .rz { display: flex; align-items: center; justify-content: center; padding: 2px; border-radius: 3px; background: #ff2a6d; font-weight: bold; font-size: 8px; margin: 0 3px; position: relative; top: -1px; }
  .player-list-item.nfl .owner { font-size: 9px; line-height: 12px; }
  /* Sleeper's rookie badge, floated after the name. */
  .player-list-item .player-meta-container .rookie-label { height: 12px; margin-left: 5px; position: absolute; }
  .section-header { display: flex; height: 16px; font-size: 11px; font-weight: 700; }
</style>
<div class="integration-players-panel"><div class="filters"><div class="header-top"><button data-pos="ALL">ALL</button><button data-pos="PG">PG</button>
    <div class="player-search-wrapper"><div class="player-search"><input placeholder="Find player"></div></div></div>
  <div class="filter-panel open"><div class="filter-row"><div class="filter-dropdown"><div class="app-dropdown"></div></div>
    <div class="filter-item"><div class="custom-checkbox-item"><div class="custom-checkbox checked nba"><span class="checkmark"></span></div></div><div class="filter-label">Free agents</div></div>
  </div></div></div>
  <div class="player-table"><div class="table-header"><div class="stat-key-header nba"></div></div><div class="ReactVirtualized__Grid"></div></div></div>
<script>
  // Keys Sleeper has no label for print capitalized (and show uppercase).
  const LABELS = { fpts_proj: 'FPTS', fpts: 'FPTS', sp: 'MIN', pts: 'PTS', tpm: '3PM', reb: 'REB', ast: 'AST', stl: 'STL', blk: 'BLK', to: 'TO',
    fgm: 'Fgm', fga: 'Fga', tpa: '3pa', ftm: 'Ftm', fta: 'Fta', GP: 'GP', Week: 'Week',
    rush_att: 'ATT', rush_yd: 'YD', rush_td: 'TD', rec: 'REC', rec_tgt: 'TAR', rec_yd: 'YD', rec_td: 'TD', pass_cmp: 'CMP', pass_att: 'ATT', pass_yd: 'YD', pass_td: 'TD' };
  const PLAYERS = ${JSON.stringify(players)};
  // Rostered players show their owner under the name, which makes the name area wider.
  // Owners are league users (a team name each); ownedPlayers maps player -> owner, as Sleeper's props do.
  const OWNERS = Object.fromEntries(PLAYERS.filter((p) => p.owner).map((p) => [p.id, p.owner]));
  const USERS = Object.fromEntries([...new Set(Object.values(OWNERS))].map((name, i) =>
    ['u' + i, { user_id: 'u' + i, display_name: name.split(' ')[0].toLowerCase(), avatar: null, metadata: { team_name: name } }]));
  const userOf = (name) => Object.values(USERS).find((u) => u.metadata.team_name === name);
  const fiberOf = (props, depth = 0) => (depth ? { memoizedProps: {}, return: fiberOf(props, depth - 1) } : { memoizedProps: props });
  const panel = {
    props: { leagueId: '${LEAGUE}', sport: 'nba', scoringSettings: { pts: 1, reb: 1 },
      usersInLeagueMap: USERS,
      rostersInLeague: Object.values(USERS).map((u, i) => ({ roster_id: i + 1, owner_id: u.user_id, players: Object.keys(OWNERS).filter((id) => OWNERS[id] === u.metadata.team_name) })),
      ownedPlayers: Object.fromEntries(Object.entries(OWNERS).map(([id, name]) => [id, userOf(name)])),
      ...${JSON.stringify(props)} },
    state: {
      playerStatsMap: Object.fromEntries(PLAYERS.map((p) => [p.id, p.stats])),
      // Sleeper's NBA projection columns; the ones a test doesn't set print "-".
      statKeys: ['fpts_proj', 'sp', 'pts', 'tpm', 'reb', 'ast', 'stl', 'blk', 'to'], statType: 'proj', sort: 'fpts_proj', positionFilter: 'ALL',
      season: '2026', statInterval: 'season', searchTerm: '',
      players: PLAYERS.map((p) => ({ player_id: p.id, team: p.team, player: { player_id: p.id, first_name: p.id, last_name: '', injury_status: null } })),
      hideOwned: false, filterByUser: false, filterByUserMap: Object.fromEntries(Object.keys(USERS).map((id) => [id, false])),
      ...${JSON.stringify(state)},
    },
    setState(update, then) {
      this.state = { ...this.state, ...(typeof update === 'function' ? update(this.state) : update) };
      render();
      this.componentDidUpdate?.();
      then?.();
    },
    fetched: [],
    _fetchData(props, state) {
      this.fetched.push([state.statType, state.statInterval]);
    },
  };
  // Sleeper's week dropdown, as its live page has it (looked at in 2026-11; look
  // again before changing this): a component given { selectedValue, onSelect,
  // placeholder, options: [{ name, value }] } and holding { selectedValue, open }.
  // An NBA league's week values are numbers and an NFL league's strings ("season"
  // on both). It starts on the value it was given, a string, so on NBA nothing
  // matches and it shows its placeholder, the season. It draws only when it
  // renders (setState or forceUpdate), from the options it holds then: a change
  // to them shows no sooner.
  const weekValue = (n) => (panel.props.sport === 'nfl' ? String(n) : n);
  const OPTIONS = [{ name: 'Season', value: 'season' }, ...Array.from({ length: 18 }, (_, i) => ({ name: 'Week ' + (i + 1), value: weekValue(i + 1) }))];
  const dropdown = {
    state: { selectedValue: String(panel.state.statInterval), open: false },
    setState(update) {
      this.state = { ...this.state, ...update };
      this.render();
    },
    forceUpdate() {
      this.render();
    },
    render() {
      const picked = OPTIONS.find((o) => o.value === this.state.selectedValue);
      const el = document.querySelector('.app-dropdown');
      el.innerHTML = '<div class="selected"></div><div class="options" hidden></div>';
      el.querySelector('.selected').textContent = picked ? picked.name : panel.state.season;
      for (const o of OPTIONS) el.querySelector('.options').appendChild(Object.assign(document.createElement('div'), { className: 'option', textContent: o.name }));
    },
  };
  dropdown.render();
  document.querySelector('.app-dropdown').__reactInternalInstance$test = { memoizedProps: { className: 'app-dropdown' }, return: { memoizedProps: { options: OPTIONS }, stateNode: dropdown } };
  function render() {
    const { playerStatsMap: map, statKeys, sort, positionFilter, hideOwned, filterByUser, filterByUserMap } = panel.state;
    const owned = panel.props.ownedPlayers;
    // NFL: group headers over the columns, fixed-width boxes in a row, as Sleeper's are.
    if (panel.props.sections && !document.querySelector('.section-header')) {
      const head = document.createElement('div');
      head.className = 'section-header';
      head.innerHTML = panel.props.sections.map(([name, width], i) => '<div class="' + name + '" style="flex: 0 0 ' + width + 'px;' + (i ? '' : ' margin-left: 156px;') + '">' + name.toUpperCase() + '</div>').join('');
      document.querySelector('.table-header').prepend(head);
    }
    document.querySelector('.stat-key-header').innerHTML = statKeys.map((k) => '<div class="label nba" data-key="' + k + '"><span>' + (LABELS[k] || k) + '</span></div>').join('');
    const view = PLAYERS.filter((p) => positionFilter === 'ALL' || p.pos === positionFilter)
      .filter((p) => !(hideOwned && owned[p.id]) && !(filterByUser && !filterByUserMap[owned[p.id]?.user_id]))
      .map((p) => ({ player_id: p.id, team: p.team }));
    // Rows beyond the fixture's players, as the extension adds them while a search is typed.
    const term = String(panel.state.searchTerm || '').trim().toLowerCase();
    for (const p of panel.state.players) {
      if (!PLAYERS.some((q) => q.id === p.player_id) && term && String(p.player.full_name).toLowerCase().includes(term)) view.push({ player_id: p.player_id, team: p.team });
    }
    const meta = (id) => PLAYERS.find((p) => p.id === id) || {};
    if (sort) view.sort((a, b) => ((map[b.player_id] || {})[sort] || -1) - ((map[a.player_id] || {})[sort] || -1));
    const grid = document.querySelector('.ReactVirtualized__Grid');
    grid.__reactInternalInstance$test = fiberOf({ players: view, playerStatsMap: map }, 3);
    const nfl = panel.props.sport === 'nfl';
    const game = (p) => (nfl ? '<div class="position-container">' + p.pos + ' - ' + p.team + '</div><div class="game-schedule-live-description">' + (p.game || 'Sun 1:00 PM') + (p.redZone ? '<span class="rz">RZ</span>' : '') + '</div>' : '');
    grid.innerHTML = view.map(({ player_id: id }) => '<div class="player-list-item' + (nfl ? ' nfl' : '') + '" data-id="' + id + '"><div class="owner-cell"></div><div class="player-meta-container"><div class="name-container"><div class="name">' + id + (meta(id).rookie ? '<img alt="rookie-label" class="rookie-label" width="12" height="12" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3Crect width=%221%22 height=%221%22 fill=%22%23a97cff%22/%3E%3C/svg%3E">' : '') + '</div>' + game(meta(id)) +
      (OWNERS[id] ? '<div class="owner"><i class="fa fa-arrow-right">→</i><div>' + USERS[owned[id].user_id].display_name + '</div></div>' : '') + '</div></div>' +
      statKeys.map((k) => '<div class="cell nba">' + (((map[id] || {})[k]) == null ? '-' : (map[id][k] / (k === 'sp' ? 60 : 1) / (map[id].gp || 1)).toFixed(1)) + '</div>').join('') + '</div>').join('');
    for (const row of grid.children) row.__reactInternalInstance$test = { memoizedProps: {}, return: { memoizedProps: { player: { player_id: row.dataset.id } } } };
  }
  document.querySelector('.stat-key-header').addEventListener('click', (e) => {
    const key = e.target.closest('.label')?.dataset.key;
    if (key) panel.setState({ sort: panel.state.sort === key ? '' : key });
  });
  document.querySelector('.filters').addEventListener('click', (e) => {
    if (e.target.dataset.pos) panel.setState({ positionFilter: e.target.dataset.pos });
  });
  render();
  // React 16 internals: the panel div's fiber returns to the component's.
  document.querySelector('.integration-players-panel').__reactInternalInstance$test = { memoizedProps: {}, return: { memoizedProps: panel.props, stateNode: panel } };
</script>`;

// Sleeper's left sidebar, reduced to its league links (inspected 2026-10-25): an
// NFL league shows its matchup under its name, an NBA league its format. The
// item component's props (league, selectLeague) and the router's sit a few
// fibers up from the link, and Sleeper's own handler sends every league to /leagues/<id>.
const NFL_LEAGUE = '1354521766382292992';
// A chopped NFL league (settings.type 3), live; Sleeper's sidebar line shows only your team there.
const CHOP_LEAGUE = '1397415652704129024';
const leagueNav = `<!doctype html><title>Sleeper</title>
<style>
  /* Sleeper's own rules for a sidebar league's matchup line (its CSS bundle, 2026-10-26). */
  body { margin: 0; background: #181e2b; color: #fff; font-family: Inter, Arial, sans-serif; } #nav { width: 300px; padding: 12px; }
  .nav-league-item-wrapper { display: flex; flex-direction: column; min-height: 80px; margin: 8px 0; white-space: nowrap; color: #fff; text-decoration: none; }
  .nav-league-item-wrapper .row { display: flex; flex-direction: row; align-items: center; margin-top: 3px; }
  .nav-league-item-wrapper .row.flip { justify-content: flex-end; flex: 1; }
  .nav-league-item { display: flex; padding: 16px 16px 4px 12px; }
  .nav-info-container { flex: 1; } .league-title { font-size: 14px; font-weight: 700; margin-bottom: 4px; }
  .nav-league-matchup { position: relative; display: flex; flex: 1; flex-direction: column; max-width: 150px; }
  .nav-league-matchup .team-name-container { position: relative; display: flex; flex-direction: row; flex: 1; justify-content: space-between; align-items: center; }
  .nav-league-matchup .small-text { display: inline-block; font-size: 10px; line-height: 12px; letter-spacing: 0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #a3bbd3; width: 60px; }
  .nav-league-matchup .right { text-align: right; justify-content: flex-end; }
  .nav-league-matchup .vs { font-size: 10px; letter-spacing: 0.2px; color: #a3bbd3; width: 30px; text-align: center; }
  .nav-league-matchup .score-container { display: flex; flex: 1; flex-direction: row; justify-content: space-between; align-items: center; height: 10px; }
  .nav-league-matchup .score-container .left-score { display: flex; flex: 1; }
  .nav-league-matchup .score-container .right-score { display: flex; flex: 1; align-items: flex-end; }
  .nav-league-matchup .win-bar-wrapper { width: 60px; margin-bottom: 6px; }
  .roster-score-and-projection-matchup { font-size: 14px; font-weight: bold; color: #fff; display: flex; flex-direction: column; align-items: center; margin-right: 6px; }
  .roster-score-and-projection-matchup.flip { flex-direction: row-reverse; margin-right: auto; margin-left: 6px; }
  .roster-score-and-projection-matchup.row { flex-direction: row; }
  .roster-score-and-projection-matchup .projections { display: flex; font-size: 10px; font-weight: normal; color: #a3bbd3; margin: 0 3px; margin-top: 1px; }
  .nav-league-item-wrapper .nav-league-item .nav-info-container .score-container .roster-score-and-projection-matchup { margin: 0; }
  .nav-league-item-wrapper .nav-league-item .nav-info-container .score-container .score { font-size: 10px; opacity: 0.7; }
</style>
<div id="nav"></div>
<script>
  window.__sleeperNav = [];
  window.__selected = [];
  const router = { push: (path) => history.pushState({}, '', path) };
  const fiber = (props, depth, rest) => (depth ? { memoizedProps: {}, return: fiber(props, depth - 1, rest) } : { memoizedProps: props, return: rest });
  const line = (left, right, [a, b], [c, d]) => '<div class="nav-league-matchup"><div class="team-name-container"><div class="small-text">' + left + '</div><div class="vs">vs.</div><div class="small-text right">' + right + '</div></div><div class="score-container"><div class="left-score"><div class="roster-score-and-projection-matchup row"><div class="score">' + a + '</div><div class="projections">' + b + '</div></div></div><div class="win-bar-wrapper"></div><div class="right-score"><div class="roster-score-and-projection-matchup flip row"><div class="score">' + c + '</div><div class="projections">' + d + '</div></div></div></div></div>';
  // [id, data-sport (the chopped league's stands apart from the plain NFL one), Sleeper's sport, settings]
  for (const [id, sport, real, settings] of [['${NFL_LEAGUE}', 'nfl', 'nfl', {}], ['${LEAGUE}', 'nba', 'nba', {}], ['${CHOP_LEAGUE}', 'chop', 'nfl', { type: 3 }]]) {
    const link = document.createElement('a');
    link.className = 'link-button nav-league-item-wrapper';
    link.href = '/';
    link.dataset.sport = sport;
    // Sleeper's own lines: an NFL matchup; a chopped league's, your team alone; an NBA league's format.
    const below = sport === 'nfl' ? line('Lou Point Conversion', 'Tank you', ['86.98', '100.21'], ['54.10', '92.40'])
      : sport === 'chop' ? line('badonkeyds', '', ['128.92', '128.92'], ['-', '0.00'])
      : '<div class="format-container"><div class="team">2026 14-Team Dynasty Standard</div></div>';
    link.innerHTML = '<div class="nav-league-item"><div class="avatar-league"></div><div class="nav-info-container"><div class="league-title">' + sport + '</div><div>' + below + '</div></div></div>';
    const item = { league: { league_id: id, sport: real, settings }, selectLeague: (x) => window.__selected.push(x), closeNavbar: () => {} };
    link.__reactInternalInstance$test = fiber(item, 2, fiber({ router, params: {} }, 5));
    document.getElementById('nav').append(link);
  }
  document.addEventListener('click', (e) => {
    const link = e.target.closest('.nav-league-item-wrapper');
    if (!link) return;
    e.preventDefault();
    window.__sleeperNav.push(link.dataset.sport);
    history.pushState({}, '', '/leagues/' + link.__reactInternalInstance$test.return.return.memoizedProps.league.league_id);
  });
</script>`;

// Sleeper's own NFL Team tab, reduced to what Optimize lineup touches: the header's
// WAIVER and TRADE buttons, and a Team component whose React-style props hold the
// lineup and save actions, with one projection per roster row. updateMatchupLeg is
// recorded instead of saved, and can be told to refuse.
const NFL_TEAM_URL = `https://sleeper.com/leagues/${NFL_LEAGUE}/team`;
const NFL_PLAYERS = {
  qbA: ['Alpha QB', 'QB', 'KC', 22], rbPlayed: ['Early RB', 'RB', 'DET', 5], wrA: ['Alpha WR', 'WR', 'SEA', 9],
  rbB: ['Beta RB', 'RB', 'NYJ', 7], wrB: ['Beta WR', 'WR', 'MIA', 8],
  qbB: ['Beta QB', 'QB', 'LAR', 18, 'Questionable'], wrC: ['Gamma WR', 'WR', 'GB', 14],
  teOut: ['Hurt TE', 'TE', 'NYG', 20, 'Out'], rbBye: ['Bye RB', 'RB', 'CHI', null],
};
// Sleeper's own NFL League tab, reduced to its matchup cards (inspected
// 2026-10-25): each row's markup as Sleeper draws it, with the live numbers it
// works out; React-style props give the roster ids and, up the tree, the rosters,
// your user id and the week shown (round). Clicking a card's header opens Sleeper's
// own modal (recorded in __nflOpened); Sleeper's tab row records which tab was clicked (__tabClicks).
// `you`: your roster id and user id (louhow's real ones, so the extension's own lookup by name agrees).
const NFL_LEAGUE_URL = `https://sleeper.com/leagues/${NFL_LEAGUE}/league`;
// `modal`: a card's click opens Sleeper's small matchup modal at once (React mounts it in the same task), its
// player rows opening Sleeper's player card (recorded in __nflModals), and Sleeper's closeModal takes it away.
const nflLeagueTab = ({ you = { roster: 1, user: 'u1' }, modal = false } = {}) => {
  const side = (t, flip) => `<div class="user${flip ? ' reverse' : ''}"><div class="matchup-owner-item"><div class="owner-container">
    <div class="row space-between"><div class="row"><div class="avatar-container"><div class="avatar" style="background-image: url(&quot;https://sleepercdn.com/avatars/thumbs/${t.av}&quot;)"></div></div>
    <div class="meta"><div class="team-name">@${t.owner}</div><div class="name">${t.team}</div></div></div>
    <div class="roster-score-and-projection-matchup"><div class="score">${t.score}</div></div></div>
    <div class="win-bar"><div style="height: 4px; width: ${t.win}%;"></div></div></div>
    <div class="bottom-row space-between"><div class="row"><div class="win-percentage-number">${t.win}%</div><div class="description">${t.record}</div></div>
    <div class="roster-score-and-projection-matchup"><div class="projections">${t.proj}</div></div></div></div></div>`;
  const pairs = [
    [{ r: 103, owner: 'someone', team: 'Moore\'s Law', score: '20.12', win: 31, record: '5-7', proj: '100.65', av: 'a3' }, { r: 104, owner: 'kjenn', team: 'KyKy', score: '-', win: 69, record: '7-5', proj: '110.04', av: 'a4' }],
    [{ r: you.roster, owner: 'louhow', team: 'Lou Point Conversion', score: '19.40', win: 90, record: '8-4', proj: '122.23', av: 'a1' }, { r: 2, owner: 'kalviar', team: 'Tank you, Jeremiah', score: '6.60', win: 10, record: '3-9', proj: '71.77', av: 'a2' }],
  ];
  return `<!doctype html><title>Sleeper</title>
<style>body { margin: 0; background: rgb(16, 33, 49); color: #fff; font-family: Lato, Arial, sans-serif; } /* Sleeper nests its cards' list in another. */ .league-tab-container { position: absolute; left: 264px; top: 100px; width: 750px; } .league-matchup-row-item { padding: 8px; border: 1px solid #456; margin: 4px 0; }</style>
<div class="postdraft-panel"><div class="center-tab-selector"><div class="item-tab">Team</div><div class="item-tab">Matchup</div><div class="item-tab">League</div></div></div>
<div class="league-tab-container"><div class="row"><div class="title">Matchups</div></div><div class="panel-row"><div class="league-matchups"><div class="league-matchups">
${pairs.map(([a, b]) => `<div class="league-matchup-row-item"><div class="matchup-header"><div class="matchup-row">${side(a)}<div class="vs-label"><div class="label">VS</div></div>${side(b, true)}</div></div></div>`).join('')}
</div></div><div class="league-tab-standings">Standings</div></div></div>
<script>
  window.__nflOpened = [];
  window.__tabClicks = [];
  document.querySelectorAll('.item-tab').forEach((tab) => tab.addEventListener('click', () => window.__tabClicks.push(tab.textContent)));
  window.__nflModals = [];
  const card = (id) => ({ type: 'PlayerCard', props: { sport: 'nfl', playerIds: [id], selectedPlayerId: id, playersMap: { [id]: { player_id: id, first_name: 'Row', last_name: id } }, week: 7 } });
  const openModal = (el) => window.__nflModals.push({ type: el.type, playerId: el.props.selectedPlayerId, ids: el.props.playerIds, known: Boolean(el.props.playersMap[el.props.selectedPlayerId]) });
  const closeModal = () => document.querySelector('.modal-item:last-of-type')?.remove();
  function sleeperModal() {
    const item = Object.assign(document.createElement('div'), { className: 'modal-item' });
    item.innerHTML = '<div class="league-matchups-modal"><div class="matchup-player-row-container"><div class="row">Row player</div></div></div>';
    const owner = { openModal, playersMap: {} };
    item.querySelector('.row').__reactInternalInstance$test = { memoizedProps: { onClick: () => owner.openModal(card('rowPlayer')) }, return: { memoizedProps: owner } };
    document.body.append(item);
  }
  const league = { rosters: [${you.roster}, 2, 103, 104].map((r) => ({ roster_id: r, owner_id: r === ${you.roster} ? '${you.user}' : 'u' + r })), userId: '${you.user}', round: 7, openModal, closeModal };
  const pairs = ${JSON.stringify(pairs.map(([a, b]) => [a.r, b.r]))};
  document.querySelectorAll('.league-matchup-row-item').forEach((row, i) => {
    row.__reactInternalInstance$test = { memoizedProps: {}, return: { memoizedProps: { rosterId1: pairs[i][0], rosterId2: pairs[i][1] }, return: { memoizedProps: league } } };
    const header = row.querySelector('.matchup-header');
    const open = () => {
      window.__nflOpened.push(i);
      if (${modal}) sleeperModal();
    };
    header.__reactInternalInstance$test = { memoizedProps: { onClick: open } };
    header.addEventListener('click', open);
  });
</script>`;
};

// A chopped NFL league (settings.type 3, teams chopped already) and Sleeper's
// own League tab in one (from its web bundle, 2026-10-26): no matchups, the
// standings (all 0-0 in a chopped league), then Recent Activity.
const chopLeagueTab = () => `<!doctype html><title>Sleeper</title>
<script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>
<style>body { margin: 0; background: rgb(16, 33, 49); color: #fff; font-family: Lato, Arial, sans-serif; } .league-tab-container { width: 820px; margin: 40px 0 0 260px; padding: 24px; background: rgb(36, 45, 60); border-radius: 12px; } .league-standings-container, .league-activity-card { padding: 16px; margin-bottom: 16px; background: rgb(44, 54, 72); border-radius: 12px; }</style>
<div class="league-tab-container"><div class="row"></div><div class="panel-row"><div class="league-tab-standings"><div class="league-standings-container"><div class="title">Standings</div><div class="league-standing-list">1 someone 0-0</div></div></div></div>
<div class="league-activity-card"><div class="title">Recent Activity</div></div></div>`;

// `wrapped`: inside Sleeper's tab frame (its tab row and scroll container), which
// the extension's own Team and Matchup tabs take the place of. `token`: logged in.
// `league`: another NFL league's id (CHOP_LEAGUE). `reserve`: who the component has on IR; `injured`: player
// id -> injury status, for players past NFL_PLAYERS.
const nflTeamTab = ({ wrapped = false, rosterId = 4, round = 7, token = false, league = NFL_LEAGUE, reserve = [], injured = {} } = {}) => `<!doctype html><title>Sleeper</title>
${token ? `<script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>` : "<script>localStorage.removeItem('token')</script>"}
<style>
  body { margin: 0; background: rgb(16, 33, 49); font-family: Lato, Arial, sans-serif; color: #fff; }
  .user-tab-menu { width: 680px; margin: 40px; padding: 20px; background: rgb(36, 45, 60); border-radius: 12px; }
  .user-tab-menu .row { display: flex; justify-content: space-between; align-items: center; }
  .actions { display: flex; }
  .btn-container { display: flex; flex-direction: column; align-items: center; width: 40px; height: 54px; margin-left: 16px; cursor: pointer; }
  .btn { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 40px; background: rgb(58, 70, 91); }
  .btn-text { margin-top: 4px; font-size: 10px; }
  .team-roster-item { padding: 6px 0; }
  .postdraft-panel { display: flex; flex-direction: column; width: 800px; height: 760px; margin: 20px 0 0 260px; background: rgb(36, 45, 60); border-radius: 12px; }
  .center-tab-selector { display: flex; gap: 8px; padding: 20px 24px; }
  .scrollbar-container { flex: 1; min-height: 0; overflow: auto; }
</style>
${wrapped ? `<div class="postdraft-panel"><div class="center-tab-selector"><span class="item-tab" onclick="history.pushState({}, '', '/leagues/${league}/matchup')">MATCHUP</span><span class="item-tab" onclick="history.pushState({}, '', '/leagues/${league}/team')">TEAM</span></div><div class="scrollbar-container"><div class="team-panel">` : ''}
<div class="user-tab-menu"><div class="row"><b>Lou Point Conversion</b><div class="actions">
  <div class="btn-container space"><div class="btn">W</div><div class="btn-text">WAIVER</div></div>
  <div class="btn-container space"><div class="btn">T</div><div class="btn-text">TRADE</div></div>
</div></div></div>
<div class="team-roster"></div>
${wrapped ? '</div></div></div>' : ''}
<script>
  window.__nflSaves = [];
  window.__nflFail = null;
  const players = ${JSON.stringify(NFL_PLAYERS)};
  const scoring = { rec_yd: 0.1 };
  const team = {
    memoizedProps: {
      sport: 'nfl', leagueId: '${league}', round: ${round}, rosterId: ${rosterId}, isTeamOwner: true, disableEdit: false,
      league: { status: 'in_season' },
      roster: { roster_id: ${rosterId}, players: Object.keys(players), reserve: ${JSON.stringify(reserve)}, taxi: [] },
      hasTeamPlayedMap: { DET: 'complete' },
      playersMap: Object.fromEntries(Object.entries(players).map(([id, [name, pos, nflTeam, , injury]]) => [id, {
        first_name: name.split(' ')[0], last_name: name.split(' ')[1], position: pos, fantasy_positions: [pos], team: nflTeam, injury_status: injury || null,
      }])),
      updateMatchupLeg: async (...args) => {
        window.__nflSaves.push(args);
        if (window.__nflFail) return { errors: [window.__nflFail] };
        team.stateNode.state.starters = team.stateNode.state.starters.map((s, i) => ({ ...s, playerId: args[4][i] }));
        return {};
      },
      rosterUpdateStarters: async () => ({ errors: ['not in season'] }),
      // As Sleeper's action does: saves IR, and the roster it answers with becomes the component's.
      rosterUpdateReserve: async (leagueId, id, reserve) => {
        const res = await fetch('https://sleeper.com/graphql', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: localStorage.getItem('token') },
          body: JSON.stringify({ variables: {}, query: 'mutation roster_update_reserve { roster_update_reserve(league_id: "' + leagueId + '", roster_id: ' + id + ', reserve: ' + JSON.stringify(reserve) + ') { roster_id } }' }) });
        const roster = (await res.json()).data.roster_update_reserve;
        team.memoizedProps.roster = { ...team.memoizedProps.roster, reserve: roster.reserve };
        return { roster };
      },
      // Sleeper's modal layer; the player card it gets is recorded.
      openModal: (el) => window.__nflModals.push({ type: el.type, playerId: el.props.selectedPlayerId, ids: el.props.playerIds, known: Boolean(el.props.playersMap[el.props.selectedPlayerId]) }),
    },
    stateNode: { state: { starters: [['QB', 'qbA'], ['RB', 'rbPlayed'], ['WR', 'wrA'], ['FLEX', 'rbB'], ['SUPER_FLEX', 'wrB']]
      .map(([slotPosition, playerId]) => ({ slotPosition, playerId })) } },
  };
  window.__nflModals = [];
  // Every player Sleeper knows, as its playersMap holds them all.
  team.memoizedProps.playersMap = new Proxy(team.memoizedProps.playersMap, { get: (map, id) => map[id] || (typeof id === 'string' ? { player_id: id, first_name: 'Any', last_name: id, injury_status: ${JSON.stringify(injured)}[id] || null } : undefined) });
  // Sleeper's Team component opens its player card for a player id (Sleeper's own _onClickPlayerNews).
  team.stateNode.props = team.memoizedProps;
  team.stateNode._onClickPlayerNews = function (id) {
    this.props.openModal({ type: 'PlayerCard', props: { sport: 'nfl', playerIds: [id], selectedPlayerId: id, playersMap: this.props.playersMap, week: 7 } });
  };
  window.__nflTeam = team;
  const roster = document.querySelector('.team-roster');
  roster.__reactInternalInstance$test = { memoizedProps: {}, return: team };
  for (const [id, [name, , , proj]] of Object.entries(players)) {
    const row = document.createElement('div');
    row.className = 'team-roster-item';
    row.innerHTML = '<span class="player-name">' + name + '</span> <div class="projections">' + (proj ?? '-') + '</div>';
    row.querySelector('.projections').__reactInternalInstance$test = { memoizedProps: {}, return: { memoizedProps: {
      playerId: id, scoringSettings: scoring, proj: proj == null ? undefined : { opponent: 'OPP', stats: { rec_yd: proj * 10 } },
    } } };
    roster.append(row);
  }
</script>`;

let context;
let page;
const pageErrors = [];
let documentBody = LOGGED_OUT;

// Stand-in for Sleeper's authenticated GraphQL: everything that carries the
// session token is answered here and recorded, so tests never touch a real lineup.
const sleeper = {
  history: null, // (playerId) -> the card's transactions; none when null
  me: null, // user id of the roster under test
  legs: {}, // round -> matchup legs
  mutations: [],
  nbaWeek: 1, // the week Sleeper says the NBA is on
  nflReserve: {}, // league -> roster id -> IR, for the NFL leagues
  nflDropped: {}, // league -> player ids dropped since, off every roster
  nflLegs: false, // answer the NFL league's matchup legs (your own, with nflSubs)
  nflSubs: null, // the AutoSubs on that leg: starter id -> sub id
  failNextMutation: false,
  // When off, Sleeper holds no leg yet for any week past the first: its leg query
  // answers with none until a lineup is saved there (`writtenAhead`).
  legsAhead: true,
  writtenAhead: new Set(),
  rosters: null, // league rosters as the mock's Sleeper currently has them
  rostersLoading: null,
  claims: [], // waiver claims submitted through the mock
  injured: new Set(), // player ids the players feed reports as Out
  // When set, each team's first game of the week is reported as finished a few
  // hours ago, with projections standing in as stats, so Lock-In has something
  // to lock; every other game is still to come, `laterShift` ms later.
  midWeek: false,
  finished: new Set(),
  // When set, the finished games tipped off at this time instead (see seenThroughTipOff).
  tipAt: null,
  laterShift: 0,
  // When set, it is week 1 of the regular season and no game has tipped off yet.
  beforeTipoff: false,
  // When set, rewrites the weekly projection rows (and so mid-week stats, which stand in from them).
  projections: null,
  // When set, the weekly per-game stat rows, as-is.
  weekStats: null,
  // When set, Sleeper turns down the session: every logged-in call gets a 401.
  rejectSession: false,
};

// Picks each team's first game of week 1 up front, since the page loads scores
// and stats in parallel and both mocks need to agree.
async function startMidWeek() {
  const res = await fetch('https://sleeper.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'query scores { scores(sport: "nba", season_type: "regular", season: "2026", week: 1) { game_id start_time metadata } }' }),
  });
  const { data } = await res.json();
  const firstByTeam = {};
  for (const g of data.scores.sort((a, b) => a.start_time - b.start_time)) {
    for (const t of [g.metadata?.home_team?.team, g.metadata?.away_team?.team]) firstByTeam[t] ??= g.game_id;
  }
  sleeper.finished = new Set(Object.values(firstByTeam));
  // Once the real week is underway (or over), later games may have been played
  // too: their tip-offs move on together, keeping their order and their days
  // (so they stay in the week), until the first is at least two hours away.
  const later = data.scores.filter((g) => !sleeper.finished.has(g.game_id)).map((g) => g.start_time);
  sleeper.laterShift = Math.max(0, Date.now() + 2 * 3600e3 - Math.min(...later));
  sleeper.midWeek = true;
  sleeper.tipAt = null;
}

// Lock-In needs the player starting when the game tipped off, and Sleeper keeps
// no lineup history, so the extension remembers the lineups it sees. Like a
// real visit, the page already open shows the lineup before the finished games
// tip off; then they tip off and the page is opened again.
async function seenThroughTipOff(ready) {
  await page.locator(panel(ready)).first().waitFor({ timeout: 30000 });
  sleeper.tipAt = Date.now();
  await page.reload();
  await page.locator(panel(ready)).first().waitFor({ timeout: 30000 });
}

function fakeMidWeek(scores) {
  for (const g of scores) {
    if (sleeper.finished.has(g.game_id)) {
      g.status = 'complete';
      g.start_time = sleeper.tipAt ?? Date.now() - 3 * 3600e3;
    } else {
      g.status = 'pre_game';
      g.start_time += sleeper.laterShift;
    }
  }
  return scores;
}

// Every game moves a day past now, keeping their order, and none has a score.
function fakeBeforeTipoff(scores) {
  const shift = Math.max(0, Date.now() + 24 * 3600e3 - Math.min(...scores.map((g) => g.start_time)));
  for (const g of scores) {
    g.status = 'pre_game';
    g.start_time += shift;
  }
  return scores;
}
async function seedLegs(round) {
  if (sleeper.legs[round]) return;
  const res = await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/matchups/${round}`);
  sleeper.legs[round] = (await res.json()).map((m) => ({
    leg: round, round, matchup_id: m.matchup_id, roster_id: m.roster_id, starters: m.starters,
    points: null, proj_points: 157.23, max_points: null, custom_points: null, starters_games: {}, subs: null,
  }));
}
// The tests expect full active rosters with empty IR, which the live league can't be counted on for: players
// on IR come off it only while there's room for them, and a roster still short is filled with free agents.
async function fillRosters(rosters) {
  const { roster_positions: slots } = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  let spare = null;
  for (const r of rosters) {
    const reserve = r.reserve || [];
    const kept = (r.players || []).filter((id) => !reserve.includes(id));
    const room = Math.max(0, slots.length + (r.taxi || []).length - kept.length);
    const back = reserve.slice(0, room);
    // From the end of the list: the tests add players from its start.
    if (back.length < room) spare ??= (await freeAgents(Infinity)).map((p) => p.id);
    r.players = [...kept, ...back, ...(back.length < room ? spare.splice(back.length - room) : [])];
    r.reserve = [];
  }
}
async function answerGraphql(route) {
  const req = route.request();
  const auth = req.headers().authorization;
  if (!auth) {
    // Public queries like scores stay live, optionally doctored for mid-week or before tip-off.
    if (!(sleeper.midWeek || sleeper.beforeTipoff) || !/query scores\b/.test(req.postDataJSON().query)) return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    (sleeper.midWeek ? fakeMidWeek : fakeBeforeTipoff)(body.data.scores);
    return route.fulfill({ response: res, json: body });
  }
  assert.ok(auth.startsWith(FAKE_TOKEN), 'sends the page session token');
  if (sleeper.rejectSession) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"unauthorized"}' });
  const { query, variables } = req.postDataJSON();
  const json = (body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  if (/query me\b/.test(query)) return json({ data: { me: { user_id: sleeper.me } } });
  // Rosters live in the mock once fetched, so saves survive a reload like they do on Sleeper.
  // Concurrent calls share one fetch, so a late response can't overwrite a save.
  if (!sleeper.rosters) {
    sleeper.rostersLoading ??= fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)
      .then((res) => res.json())
      .then(async (rosters) => {
        await fillRosters(rosters);
        sleeper.rosters = rosters;
        sleeper.rostersLoading = null;
      });
    await sleeper.rostersLoading;
  }
  for (const nfl of [NFL_LEAGUE, CHOP_LEAGUE]) {
    if (/query league_rosters\b/.test(query) && query.includes(nfl)) {
      // The live league can have a healthy player on IR, which freezes the lineup; these tests need it editable.
      const live = await (await fetch(`https://api.sleeper.app/v1/league/${nfl}/rosters`)).json();
      for (const r of live) r.reserve = sleeper.nflReserve?.[nfl]?.[r.roster_id] || [];
      const dropped = sleeper.nflDropped[nfl] || [];
      // A chopped team's roster has no players at all (null).
      for (const r of live) if (r.players) r.players = r.players.filter((id) => !dropped.includes(id));
      return json({ data: { league_rosters: live } });
    }
    // A drop sent by Sleeper's own page; what it dropped is in nflDropped.
    if (/mutation league_create_transaction\b/.test(query) && query.includes(nfl)) return json({ data: { league_create_transaction: { status: 'complete' } } });
    if (/query matchup_legs\b/.test(query) && query.includes(nfl)) {
      if (!sleeper.nflLegs || nfl !== NFL_LEAGUE) return json({ data: { matchup_legs: null } });
      // Your leg for the week asked, with the AutoSubs the mock holds.
      const live = await (await fetch(`https://api.sleeper.app/v1/league/${nfl}/rosters`)).json();
      const mine = live.find((r) => r.owner_id === sleeper.me);
      const round = Number(query.match(/round: (\d+)/)[1]);
      return json({ data: { matchup_legs: [{ league_id: nfl, leg: round, round, matchup_id: 1, roster_id: mine.roster_id, starters: mine.starters, subs: sleeper.nflSubs }] } });
    }
    if (/mutation update_matchup_leg\b/.test(query) && query.includes(nfl)) {
      sleeper.mutations.push({ query, variables });
      if ('subs' in variables) sleeper.nflSubs = Object.keys(JSON.parse(variables.subs)).length ? JSON.parse(variables.subs) : null;
      return json({ data: { update_matchup_leg: { leg: 8, round: 8, roster_id: Number(query.match(/roster_id: (\d+)/)[1]), starters: JSON.parse(query.match(/starters: (\[[^\]]*\])/)[1]), subs: sleeper.nflSubs } } });
    }
  }
  if (/query league_rosters\b/.test(query)) return json({ data: { league_rosters: sleeper.rosters } });
  if (/query league_transactions_filtered\b/.test(query)) {
    return json({ data: { league_transactions_filtered: sleeper.claims.filter((c) => c.status === 'pending') } });
  }
  const pairs = (keys = [], values = []) => (keys.length ? Object.fromEntries(keys.map((k, i) => [k, values[i]])) : null);
  if (/mutation (submit_waiver_claim|league_create_transaction)\b/.test(query)) {
    sleeper.mutations.push({ query, variables });
    const tx = {
      transaction_id: String(1000 + sleeper.mutations.length), leg: 1, roster_ids: variables.v_adds,
      adds: pairs(variables.k_adds, variables.v_adds), drops: pairs(variables.k_drops, variables.v_drops),
      settings: pairs(variables.k_settings, variables.v_settings),
    };
    if (/submit_waiver_claim/.test(query)) {
      sleeper.claims.push({ ...tx, type: 'waiver', status: 'pending' });
      return json({ data: { submit_waiver_claim: tx } });
    }
    const roster = sleeper.rosters.find((r) => r.roster_id === variables.v_adds[0]);
    roster.players = [...roster.players.filter((id) => !variables.k_drops.includes(id)), ...variables.k_adds];
    return json({ data: { league_create_transaction: { ...tx, type: 'free_agent', status: 'complete' } } });
  }
  if (/mutation (update|cancel)_waiver_claim\b/.test(query)) {
    sleeper.mutations.push({ query, variables });
    const claim = sleeper.claims.find((c) => c.transaction_id === query.match(/transaction_id: "(\d+)"/)[1]);
    if (/update_waiver_claim/.test(query)) claim.settings = pairs(variables.k_settings, variables.v_settings);
    else claim.status = 'cancelled';
    return json({ data: { [/update/.test(query) ? 'update_waiver_claim' : 'cancel_waiver_claim']: claim } });
  }
  if (/mutation roster_update_reserve\b/.test(query) && query.includes(NFL_LEAGUE)) {
    sleeper.mutations.push({ query, variables });
    const rosterId = Number(query.match(/roster_id: (\d+)/)[1]);
    const reserve = JSON.parse(query.match(/reserve: (\[[^\]]*\])/)[1]);
    (sleeper.nflReserve[NFL_LEAGUE] ||= {})[rosterId] = reserve;
    const live = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
    return json({ data: { roster_update_reserve: { ...live.find((r) => r.roster_id === rosterId), reserve } } });
  }
  if (/mutation roster_update_reserve\b/.test(query)) {
    sleeper.mutations.push({ query, variables });
    const roster = sleeper.rosters.find((r) => r.roster_id === Number(query.match(/roster_id: (\d+)/)[1]));
    roster.reserve = JSON.parse(query.match(/reserve: (\[[^\]]*\])/)[1]);
    return json({ data: { roster_update_reserve: roster } });
  }
  if (/mutation roster_update_taxi\b/.test(query)) {
    sleeper.mutations.push({ query, variables });
    const rosterId = Number(query.match(/roster_id: (\d+)/)[1]);
    const roster = sleeper.rosters.find((r) => r.roster_id === rosterId);
    roster.taxi = JSON.parse(query.match(/taxi: (\[[^\]]*\])/)[1]);
    return json({ data: { roster_update_taxi: roster } });
  }
  if (/query league_transactions_by_player\b/.test(query)) {
    const history = sleeper.history ? sleeper.history(query.match(/player_id: "([^"]+)"/)[1]) : [];
    return json({ data: { league_transactions_by_player: history } });
  }
  const round = Number(query.match(/round: (\d+)/)?.[1]);
  if (!round) return json({ errors: [{ message: `unmocked: ${query.slice(0, 60)}` }] });
  await seedLegs(round);
  if (/query matchup_legs\b/.test(query)) {
    const none = round !== 1 && !sleeper.legsAhead && !sleeper.writtenAhead.has(round);
    return json({ data: { matchup_legs: none ? [] : sleeper.legs[round] } });
  }
  if (/mutation update_matchup_leg\b/.test(query)) {
    sleeper.mutations.push({ query, variables });
    sleeper.writtenAhead.add(round);
    if (sleeper.failNextMutation) {
      sleeper.failNextMutation = false;
      return json({ errors: [{ message: 'Player is locked', path: ['update_matchup_leg'] }], data: null });
    }
    const rosterId = Number(query.match(/roster_id: (\d+)/)[1]);
    const leg = sleeper.legs[round].find((l) => l.roster_id === rosterId);
    leg.starters = JSON.parse(query.match(/starters: (\[[^\]]*\])/)[1]);
    if (variables.starters_games) leg.starters_games = JSON.parse(variables.starters_games);
    return json({ data: { update_matchup_leg: leg } });
  }
  return json({ errors: [{ message: `unmocked: ${query.slice(0, 60)}` }] });
}

before(async () => {
  mkdirSync(OUT, { recursive: true });
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await context.route('https://sleeper.com/**', (route) =>
    route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: documentBody })
      : route.continue());
  await context.route('https://sleeper.com/graphql', answerGraphql);
  await context.route('https://api.sleeper.app/v1/players/nba', async (route) => {
    if (!sleeper.injured.size) return route.continue();
    const res = await route.fetch();
    const players = await res.json();
    for (const id of sleeper.injured) players[id].injury_status = 'Out';
    return route.fulfill({ response: res, json: players });
  });
  // Player card game logs (and the Form column's) arrive late, as on a slow connection, so tests see the loading state.
  await context.route(/api\.sleeper\.app\/(stats|projections)\/nba\/player\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return route.fallback();
  });
  await context.route(`https://api.sleeper.app/v1/league/${LEAGUE}`, async (route) => {
    if (!sleeper.leagueSettings) return route.continue();
    const res = await route.fetch();
    const league = await res.json();
    return route.fulfill({ response: res, json: { ...league, settings: { ...league.settings, ...sleeper.leagueSettings } } });
  });
  await context.route('https://api.sleeper.app/v1/state/nba', async (route) => {
    // The tests' data is week 1's, whatever week Sleeper is really on.
    const res = await route.fetch();
    return route.fulfill({ response: res, json: { ...(await res.json()), season_type: 'regular', week: sleeper.nbaWeek, display_week: sleeper.nbaWeek } });
  });
  await context.route(/api\.sleeper\.app\/projections\/nba\/\d+\/\d+/, async (route) => {
    if (!sleeper.projections) return route.continue();
    const res = await route.fetch();
    return route.fulfill({ response: res, json: sleeper.projections(await res.json()) });
  });
  await context.route('https://api.sleeper.app/stats/nba/**', async (route) => {
    // Only the weekly stats are doctored; the player card's own stats go through.
    if (!/\/stats\/nba\/\d+\/\d+/.test(route.request().url())) return route.fallback();
    // Before tip-off nothing this season has been played, whichever week is asked.
    if (sleeper.beforeTipoff && /\/stats\/nba\/2026\/\d+/.test(route.request().url())) return route.fulfill({ json: [] });
    // The doctored weeks are week 1; the weeks before (last season's, for score colors) are Sleeper's.
    if (!/\/stats\/nba\/\d+\/1(\?|$)/.test(route.request().url())) return route.continue();
    if (sleeper.weekStats) return route.fulfill({ json: sleeper.weekStats });
    if (!sleeper.midWeek) return route.continue();
    const url = route.request().url().replace('/stats/', '/projections/');
    const raw = await (await fetch(url)).json();
    const projections = sleeper.projections ? sleeper.projections(raw) : raw;
    const stats = projections.filter((p) => sleeper.finished.has(p.game_id)).map((p) => ({ ...p, category: 'stat' }));
    return route.fulfill({ json: stats });
  });
  // Checks every frame what the user would see: Sleeper's placeholder, or a
  // half-built panel (anything before the first full render).
  await context.addInitScript(() => {
    window.__paint = { placeholder: false, partial: false, full: false };
    const tick = () => {
      const ph = document.querySelector('.empty-panel-container');
      if (ph && ph.offsetParent !== null) window.__paint.placeholder = true;
      const root = document.getElementById('sleeper-nba-panel')?.shadowRoot;
      if (root && !window.__paint.full) {
        if (root.querySelector('.card, .mu-head, .msg.error')) window.__paint.full = true;
        else if (root.querySelector('.root')?.childElementCount) window.__paint.partial = true;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (e) => pageErrors.push(String(e)));
});

after(async () => {
  await context?.close();
  assert.deepEqual(pageErrors, [], 'no uncaught page errors');
});

test('fills the empty Team tab in place', async () => {
  await page.goto(TEAM_URL);
  await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => window.__paint), { placeholder: false, partial: false, full: true },
    "never paints Sleeper's placeholder or a half-built panel");
  assert.equal(await page.locator('.empty-panel-container').isVisible(), false, 'placeholder hidden');
  const box = await page.locator('#sleeper-nba-panel').boundingBox();
  const tabs = await page.locator('.center-tab-selector').boundingBox();
  assert.ok(box.y >= tabs.y + tabs.height - 1 && box.x >= 264 && box.x + box.width <= 1064, 'sits under the tab bar inside the center panel');
  assert.ok(box.y + box.height <= 798 + 1, 'does not overflow the center panel');
});

test('shows starters with a full week of days and real projections', async () => {
  // Before tip-off, so every game has a start time to show, whenever the suite runs.
  sleeper.beforeTipoff = true;
  await page.reload();
  await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
  const headings = await page.locator(panel('h3')).allTextContents();
  assert.deepEqual(headings.slice(0, 2), ['Starters', 'Bench']);
  for (const h of ['Injured Reserve', 'Taxi Squad', 'Draft Picks']) assert.ok(headings.includes(h), `missing ${h}`);
  const firstDays = page.locator(panel('.card')).first().locator('.day');
  assert.equal(await firstDays.count(), 7);
  const values = await page.locator(panel('.card .cell .v')).allTextContents();
  assert.ok(values.some((v) => /^\d+\.\d\d$/.test(v)), 'some game cells show projected points');
  const times = await page.locator(panel('.time')).allTextContents();
  assert.ok(times.some((t) => /^\d{1,2}:\d\d(am|pm)$/.test(t)), 'game times come from the scores query');
  assert.match(await page.locator(panel('.week-label')).textContent(), /Week \d+\s*[A-Z]{3} \d+-/);
  assert.match(await page.locator(panel('.team-card')).textContent(), /proj \d+\.\d\d/);
  assert.match(await page.locator(panel('.line2')).first().textContent(), /\d+% Start\s*\|\s*\d+% Rostered/);
  await page.screenshot({ path: `${OUT}team.png` });
  await page.locator(panel('.body')).evaluate((b) => { b.scrollTop = b.scrollHeight; });
  await page.screenshot({ path: `${OUT}team-bottom.png` });
  sleeper.beforeTipoff = false;
  await page.reload();
  await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
});

test('team picker: every team A to Z with its avatar, switches roster and persists across reloads', async () => {
  const button = page.locator(panel('.team-pick .tp-button'));
  const names = await page.locator(panel('.tp-menu [data-pick-roster] b')).allTextContents();
  assert.ok(names.length > 1);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)), 'alphabetical');
  assert.equal(await page.locator(panel('.tp-menu')).isVisible(), false);
  await button.click();
  await page.locator(panel('.tp-menu')).waitFor();
  await page.screenshot({ path: `${OUT}team-picker.png` });
  const ids = await page.locator(panel('.tp-menu [data-pick-roster]')).evaluateAll((els) => els.map((el) => el.dataset.pickRoster));
  const current = await button.getAttribute('data-roster');
  const other = ids.find((id) => id !== current);
  const before = await page.locator(panel('.team-name')).textContent();
  await page.locator(panel(`.tp-menu [data-pick-roster="${other}"]`)).click();
  await page.waitForFunction((b) => document.querySelector('#sleeper-nba-panel').shadowRoot.querySelector('.team-name').textContent !== b, before);
  await page.locator(panel('.tp-menu')).waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator(panel('.card .days')).first().waitFor();
  assert.equal(await page.locator(panel('.team-pick .tp-button')).getAttribute('data-roster'), other);
});

test('week navigation loads the next week', async () => {
  const label = page.locator(panel('.week-label b'));
  const before = await label.textContent();
  await page.locator(panel('[data-action="next"]')).click();
  await page.waitForFunction((b) => document.querySelector('#sleeper-nba-panel').shadowRoot.querySelector('.week-label b').textContent !== b, before);
  await page.locator(panel('.card .days')).first().waitFor();
  await page.locator(panel('[data-action="prev"]')).click();
  await page.waitForFunction((b) => document.querySelector('#sleeper-nba-panel').shadowRoot.querySelector('.week-label b').textContent === b, before);
});

test('a week ahead: your lineup for it is yours to set and Optimize plans its first game day, both saved to that week\'s leg', async () => {
  documentBody = LOGGED_IN;
  sleeper.rosters = null;
  sleeper.midWeek = false;
  sleeper.beforeTipoff = true;
  const myRoster = await openMyTeam(TEAM_URL);
  const mine = sleeper.rosters.find((r) => r.roster_id === myRoster.roster_id);
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  const players = await (await fetch('https://api.sleeper.app/v1/players/nba')).json();
  // Week 2's first day of games (before tip-off, every game keeps its day), and a
  // bench player of yours who plays that day: projected a monster game, Optimize must start them.
  const { data } = await (await fetch('https://sleeper.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'query scores { scores(sport: "nba", season_type: "regular", season: "2026", week: 2) { game_id date start_time status metadata } }' }),
  })).json();
  const firstDay = data.scores.map((g) => g.date).sort()[0];
  const thatDay = new Set(data.scores.filter((g) => g.date === firstDay).flatMap((g) => [g.metadata?.home_team?.team, g.metadata?.away_team?.team]));
  await seedLegs(2);
  const leg2 = sleeper.legs[2].find((l) => l.roster_id === myRoster.roster_id);
  const placed = new Set([...leg2.starters, ...(mine.taxi || []), ...(mine.reserve || [])]);
  const star = mine.players.find((id) => !placed.has(id) && thatDay.has(players[id]?.team));
  assert.ok(star, `a bench player plays on ${firstDay}`);
  sleeper.projections = (rows) => rows.map((r) => (r.player_id === star ? { ...r, stats: { pts: 80 / league.scoring_settings.pts } } : r));
  await page.reload();
  await page.locator(panel('.taxi-head .hint')).waitFor({ timeout: 30000 });

  // Forward a week: marked as upcoming, and your lineup there is yours to set; taxi and IR are not.
  await page.locator(panel('[data-action="next"]')).click();
  await page.locator(panel('.week-label .ahead')).waitFor();
  assert.equal(await shadowText('.week-label b'), 'Week 2');
  assert.equal(await shadowText('.week-label .ahead'), 'Upcoming');
  await page.locator(panel('.card .days')).first().waitFor();
  assert.equal(await page.locator(panel('.rhead .hint')).first().textContent(), 'Tap a position to set your lineup for week 2');
  assert.ok(await page.locator(panel('button.slot[data-spot^="s:"]')).count(), 'starters can move');
  assert.equal(await page.locator(panel('[data-spot^="t:"], [data-spot^="r:"], [data-spot^="te:"], [data-spot^="re:"]')).count(), 0, 'taxi and IR are set from the week on now');
  assert.equal(await page.locator(panel('button.cell[data-lock]')).count(), 0, 'nothing to lock');
  await page.screenshot({ path: `${OUT}team-ahead.png` });
  await assertFitsAtWidths('team tab, a week ahead');

  // A swap saves to week 2's leg, and says so.
  const before = sleeper.mutations.length;
  await page.locator(panel('button.slot[data-spot="s:0"]')).click();
  await page.locator(panel(`.card.target button.slot:not([data-spot="b:${star}"])`)).first().click();
  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), /^Saved for week 2: /);
  assert.equal(sleeper.mutations.length, before + 1, 'one save');
  assert.match(sleeper.mutations.at(-1).query, new RegExp(`update_matchup_leg\\(league_id: "${LEAGUE}", roster_id: ${myRoster.roster_id}, leg: 2, round: 2, starters: `));
  assert.equal(await shadowText('.week-label b'), 'Week 2', 'stays on the week');
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });

  // Optimize plans week 2's first day of games, with nothing to lock, and saves to its leg.
  const optimize = page.locator(panel('button.optimize'));
  assert.equal(await optimize.getAttribute('title'), 'Propose the best starting lineup for week 2');
  await optimize.click();
  await page.locator(dialog('.os-row')).first().waitFor();
  assert.equal(await dialogText('.dialog-head .sub'), 'Week 2 · upcoming');
  const day = new Date(`${firstDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
  assert.match(await dialogText('.op-sum'), new RegExp(`Week projection\\s*Locked or final score per starter\\s*\\d+\\.\\d\\d\\s*→\\s*\\d+\\.\\d\\d\\s*\\+\\d+\\.\\d\\d`));
  assert.equal(await page.locator(dialog('.os-row.lock')).count(), 0);
  const starRow = page.locator(dialog('.os-row.swap')).filter({ has: page.locator(`.os-p.in [data-player="${star}"]`) });
  assert.equal(await starRow.count(), 1, 'the must-start for that day comes in');
  await page.screenshot({ path: `${OUT}optimize-ahead.png` });
  await page.locator(dialog('[data-action="apply-lineup"]')).click();
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), /^Saved for week 2: /);
  const applied = sleeper.mutations.at(-1);
  assert.match(applied.query, /mutation update_matchup_leg/);
  assert.match(applied.query, /, leg: 2, round: 2, starters: /);
  assert.equal(applied.variables.starters_games, undefined, 'no locks in a week ahead');
  assert.ok(JSON.parse(applied.query.match(/starters: (\[[^\]]*\])/)[1]).includes(star), 'the star starts');
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });

  // Before Sleeper holds a leg for the week (its leg query answers with none), the
  // lineup is still yours to set: the save creates the leg, which then reads back.
  sleeper.legsAhead = false;
  sleeper.writtenAhead = new Set();
  await page.reload();
  await page.locator(panel('.taxi-head .hint')).waitFor({ timeout: 30000 });
  await page.locator(panel('[data-action="next"]')).click();
  await page.locator(panel('.week-label .ahead')).waitFor();
  await page.locator(panel('button.slot[data-spot="s:0"]')).waitFor();
  assert.ok(await page.locator(panel('button.optimize')).count(), 'Optimize too');
  const noLeg = sleeper.mutations.length;
  await page.locator(panel('button.slot[data-spot="s:0"]')).click();
  await page.locator(panel('.card.target button.slot')).first().click();
  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), /^Saved for week 2: /);
  assert.equal(sleeper.mutations.length, noLeg + 1);
  assert.match(sleeper.mutations.at(-1).query, /, leg: 2, round: 2, starters: /);
  assert.ok(sleeper.writtenAhead.has(2), 'the leg now exists');
  await page.keyboard.press('Escape');

  sleeper.legsAhead = true;
  sleeper.projections = null;
  sleeper.beforeTipoff = false;
  // Back to the logged-out page the tests around this one run on.
  documentBody = LOGGED_OUT;
  await page.goto(TEAM_URL);
  await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
});

test('logs every API call, including the GraphQL query', async () => {
  await page.locator(panel('[data-tab="api"]')).click();
  await page.locator(panel('ol.calls code')).first().waitFor();
  const paths = await page.locator(panel('ol.calls code')).allTextContents();
  for (const p of [`/v1/league/${LEAGUE}/rosters`, '/v1/players/nba', '/projections/nba/', '/stats/nba/', '/players/nba/research/', 'graphql scores', '/traded_picks']) {
    assert.ok(paths.some((x) => x.includes(p)), `missing ${p}`);
  }
  assert.ok(!(await page.locator(panel('.status.bad')).count()), 'no failed calls');
  await page.locator(panel('ol.calls summary')).filter({ hasText: 'graphql scores' }).first().click();
  await page.locator(panel('pre.request')).waitFor();
  await page.screenshot({ path: `${OUT}api.png` });
  await page.locator(panel('[data-tab="page"]')).click();
});

test('unmounts on other league tabs and restores the placeholder', async () => {
  await page.evaluate((id) => history.pushState({}, '', `/leagues/${id}/trend`), LEAGUE);
  await page.locator('#sleeper-nba-panel').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.empty-panel-container').isVisible(), true);
  await page.evaluate(() => history.back());
  await page.locator(panel('.card')).first().waitFor();
});

test('floats when the page has no placeholder to fill', async () => {
  documentBody = NO_PLACEHOLDER;
  await page.goto(TEAM_URL);
  await page.locator('#sleeper-nba-panel.floating').waitFor({ timeout: 10000 });
  await page.locator(panel('.card .days')).first().waitFor();
  await page.screenshot({ path: `${OUT}floating.png` });
  documentBody = LOGGED_OUT;
});

const shadowText = (sel) => page.locator(panel(sel)).textContent();

// With live data, a starter leaving the lineup may have a score that counts
// (a finished game locked, lockable or their last), and the panel asks first;
// a plain move says yes and goes on. Waits for the dialog or the save's notice.
async function answerScoreAsk() {
  const ask = page.locator(dialog('[data-action="swap-confirm"]'));
  await Promise.race([ask.waitFor({ timeout: 10000 }), page.locator(panel('.notice')).waitFor({ timeout: 10000 })]).catch(() => {});
  if (await ask.count()) await ask.click();
}

test('logged in: swaps a bench player into the lineup', async () => {
  documentBody = LOGGED_IN;
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)).json();
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  const mine = users.find((u) => u.display_name === 'louhow');
  sleeper.me = mine.user_id;
  const myRoster = rosters.find((r) => r.owner_id === mine.user_id);

  await page.goto(TEAM_URL);
  await pickRoster(myRoster.roster_id);
  await page.locator(panel('button.slot')).first().waitFor({ timeout: 30000 });
  assert.match(await shadowText('.rhead:first-of-type .hint'), /Tap a position to update your lineup/);
  const card = await shadowText('.team-card');
  assert.match(card, /proj \d+\.\d\d/);
  assert.doesNotMatch(card, /157\.23/, 'added up, never the leg\'s projection (set before the week, it never moves)');

  // Pick the first bench player, then the first highlighted starter slot.
  const benchSpot = page.locator(panel('.card button.slot.bn')).first();
  const benchId = (await benchSpot.getAttribute('data-spot')).slice(2);
  await benchSpot.click();
  await page.locator(panel('.card.selected')).waitFor();
  const target = page.locator(panel('.card.target button.slot[data-spot^="s:"]')).first();
  assert.ok(await target.count(), 'some starter slot accepts the bench player');
  assert.ok(await page.locator(panel('.card.dim')).count(), 'ineligible spots are dimmed');
  await page.screenshot({ path: `${OUT}swap-picking.png` });
  const slotIndex = Number((await target.getAttribute('data-spot')).slice(2));
  await target.click();
  await answerScoreAsk();

  await page.locator(panel('.notice.ok')).waitFor();
  const mutation = sleeper.mutations.at(-1);
  assert.match(mutation.query, new RegExp(`roster_id: ${myRoster.roster_id}, leg: 1, round: 1`));
  const saved = JSON.parse(mutation.query.match(/starters: (\[[^\]]*\])/)[1]);
  assert.equal(saved[slotIndex], benchId, 'bench player saved into the chosen slot');
  assert.deepEqual(mutation.variables, {}, 'no Lock-In picks are sent with a plain swap');
  await page.locator(panel(`button.slot[data-spot="s:${slotIndex}"]`)).waitFor();
  const starterNames = await page.locator(panel('.card button.slot[data-spot^="s:"]')).evaluateAll((els) =>
    els.map((el) => el.closest('.card').querySelector('.name').textContent));
  const players = await (await fetch('https://api.sleeper.app/v1/players/nba')).json();
  assert.equal(starterNames[slotIndex], players[benchId].full_name, 'refetched lineup shows the new starter');
  await page.screenshot({ path: `${OUT}swap-saved.png` });
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });
});

test('logged in: a refused save shows the error and Escape cancels a pick', async () => {
  sleeper.failNextMutation = true;
  await page.locator(panel('.card button.slot.bn')).first().click();
  await page.locator(panel('.card.target button.slot')).first().click();
  await answerScoreAsk();
  await page.locator(panel('.notice.error')).waitFor();
  assert.match(await shadowText('.notice.error'), /Player is locked/);

  await page.locator(panel('.card button.slot.bn')).first().click();
  await page.locator(panel('.card.selected')).waitFor();
  await page.keyboard.press('Escape');
  await page.locator(panel('.card.selected')).waitFor({ state: 'detached' });
});

test('logged in: the API log tags authenticated calls and never shows the token', async () => {
  await page.locator(panel('[data-tab="api"]')).click();
  await page.locator(panel('ol.calls code')).first().waitFor();
  const paths = await page.locator(panel('ol.calls code')).allTextContents();
  for (const p of ['graphql me', 'graphql matchup_legs (week 1)', 'graphql update_matchup_leg (week 1)']) {
    assert.ok(paths.includes(p), `missing ${p}`);
  }
  assert.ok(await page.locator(panel('.auth')).count());
  await page.locator(panel('ol.calls summary')).filter({ hasText: 'update_matchup_leg' }).first().click();
  await page.locator(panel('pre.request')).first().waitFor();
  const html = await page.locator('#sleeper-nba-panel').evaluate((h) => h.shadowRoot.innerHTML);
  assert.ok(!html.includes(FAKE_TOKEN), 'token never rendered');
  await page.locator(panel('[data-tab="page"]')).click();
  documentBody = LOGGED_OUT;
});

test('matchup: fills the Matchup tab with both teams', async () => {
  documentBody = LOGGED_OUT;
  await page.goto(MATCHUP_URL);
  await page.locator(panel('.mu-head')).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.empty-panel-container').isVisible(), false);
  assert.match(await page.locator(panel('[data-tab="page"]')).textContent(), /Matchup/);
  const head = await shadowText('.mu-head');
  assert.match(head, /\d+% WIN.*VS.*\d+% WIN/s);
  assert.match(head, /\(#\d+\)/, 'standings rank');
  // The median isn't a matchup of its own: just the matchup, its teams wearing a medallion when over it.
  assert.equal(await page.locator(panel('.mu-head')).count(), 1);
  assert.equal(await page.locator(panel('.median-bar')).count(), 0, 'its banner is the League tab\'s');
  assert.equal(await page.locator(panel('.mu-row')).first().locator('.mp').count(), 2);
  assert.ok(await page.locator(panel('.chip img')).count(), 'team logos for the week');
  assert.ok(!(await page.locator(panel('[data-lock]')).count()), 'no lock controls when logged out');
  await page.screenshot({ path: `${OUT}matchup.png` });
  // The picker picks a matchup: both teams, each with its avatar and name.
  const pick = page.locator(panel('.pair-pick'));
  const names = async (el) => (await el.locator('.tp-name').allTextContents()).map((x) => x.trim());
  const left = (await page.locator(panel('.mu-team.mine .team-name')).textContent()).trim();
  const right = (await page.locator(panel('.mu-team.theirs .team-name')).textContent()).trim();
  assert.deepEqual(await names(pick.locator('.tp-button')), [left, right], 'the matchup shown, left team first');
  await pick.locator('.tp-button').click();
  const options = pick.locator('.tp-menu [data-pick-roster]');
  const matchups = (await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/matchups/1`)).json()).filter((m) => m.matchup_id != null);
  assert.equal(await options.count(), new Set(matchups.map((m) => m.matchup_id)).size, 'one entry a matchup');
  for (let i = 0; i < await options.count(); i++) assert.equal((await names(options.nth(i))).length, 2, 'two teams an entry');
  assert.equal(await options.locator('.tp-avatar').count(), 2 * await options.count());
  await page.screenshot({ path: `${OUT}matchup-picker.png` });
  const [first] = await names(options.nth(0));
  const other = options.nth(1);
  const [a, b] = await names(other);
  await other.click();
  await page.locator(panel('.mu-team.mine .team-name')).filter({ hasText: a }).waitFor();
  assert.equal((await page.locator(panel('.mu-team.theirs .team-name')).textContent()).trim(), b);
  // Arrow keys go through the matchups and stop at the ends.
  await page.keyboard.press('ArrowUp');
  await page.locator(panel('.mu-team.mine .team-name')).filter({ hasText: first }).waitFor();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  assert.equal((await page.locator(panel('.mu-team.mine .team-name')).textContent()).trim(), first, 'the first matchup stays');
});

test('matchup: switching to Team keeps the session and data', async () => {
  const calls = await page.locator(panel('[data-tab="api"]')).getAttribute('title');
  await page.evaluate((id) => history.pushState({}, '', `/leagues/${id}/team`), LEAGUE);
  await page.locator(panel('.team-card')).waitFor();
  assert.equal(await page.locator(panel('[data-tab="api"]')).getAttribute('title'), calls, 'no refetch');
  await assertFitsAtWidths('Team tab');
});

// Whatever the tab, the extension's panel never outgrows Sleeper's panel at any width, so the
// page never scrolls sideways. Anything inside a scroller of its own (a table box) is its own business.
async function assertFitsAtWidths(label, widths = [800, 600, 480]) {
  for (const width of widths) {
    const tag = await page.addStyleTag({ content: `.postdraft-panel, .league-panel, .league-panel-tabs-wrapper { width: ${width}px !important; }` });
    const fit = await page.evaluate(() => {
      const host = document.querySelector('#sleeper-nba-panel');
      const box = host.getBoundingClientRect();
      const scrolls = (el) => { for (let e = el.parentElement; e && e !== host.shadowRoot; e = e.parentElement) { if (e.classList?.contains('root')) break; if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowX)) return true; } return false; };
      const spill = [...host.shadowRoot.querySelectorAll('*')]
        .filter((el) => el.getClientRects().length && !scrolls(el) && el.getBoundingClientRect().right > box.right + 0.5)
        .slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
      const bar = host.shadowRoot.querySelector('.toolbar');
      const kids = bar ? [...bar.querySelectorAll('.tabs > *, .tools > *')].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect()) : [];
      const overlap = kids.some((a, i) => kids.some((b, j) => i < j && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5));
      return { width: Math.round(box.width), spill, overlap, page: document.documentElement.scrollWidth - innerWidth };
    });
    await tag.evaluate((el) => el.remove());
    assert.deepEqual([fit.spill, fit.overlap, fit.page], [[], false, 0], `${label} fits a ${width}px panel ${JSON.stringify(fit)}`);
  }
}

test('matchup: locks in a finished game for your starter', async () => {
  documentBody = LOGGED_IN;
  await startMidWeek();
  sleeper.legs = {};
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  const myRoster = rosters.find((r) => r.owner_id === sleeper.me);

  await page.goto(MATCHUP_URL);
  await seenThroughTipOff('.tp-button');
  await pickRoster(myRoster.roster_id);
  const open = page.locator(panel('.mp.mine button.lk.open:not(.maybe)'));
  await open.first().waitFor({ timeout: 30000 });
  assert.ok(!(await page.locator(panel('.mp.theirs button.lk')).count()), "no lock buttons on the opponent's side");
  await page.screenshot({ path: `${OUT}lock-open.png` });
  assert.ok(await page.locator(panel('button.optimize[data-action="optimize"]')).isVisible(), 'Optimize lineup on the Matchup tab');
  await assertFitsAtWidths('Matchup tab');

  const ref = await open.first().getAttribute('data-lock');
  const [rosterId, playerId] = ref.split(':');
  assert.equal(Number(rosterId), myRoster.roster_id);
  const before = sleeper.mutations.length;
  // The header is Sleeper's running total: each starter's locked game, else their final game once it is done.
  const headerPts = async () => Number((await page.locator(panel('.mu-team.mine .mu-pts')).textContent()).match(/\d+\.\d\d/)[0]);
  const headerBefore = await headerPts();
  await open.first().click();
  const go = page.locator(panel(`[data-lock-confirm="${ref}"]`));
  assert.match(await go.textContent(), /^Lock \d+\.\d\d$/);
  assert.notEqual(await go.textContent(), 'Lock 0.00', 'the finished game has stats');
  assert.equal(sleeper.mutations.length, before, 'nothing saved before confirming');
  await page.screenshot({ path: `${OUT}lock-confirm.png` });
  await go.click();

  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), /^Locked .+: \d+\.\d\d$/);
  assert.equal(sleeper.mutations.length, before + 1);
  const { query, variables } = sleeper.mutations.at(-1);
  const locks = JSON.parse(variables.starters_games);
  assert.ok(sleeper.finished.has(locks[playerId]), 'locks the finished game');
  const leg = sleeper.legs[1].find((l) => l.roster_id === myRoster.roster_id);
  assert.match(query, new RegExp(`starters: ${JSON.stringify(leg.starters).replace(/[[\]]/g, '\\$&')}`), 'lineup unchanged');
  const card = page.locator(panel('.mp.mine.is-locked'));
  await card.first().waitFor();
  assert.equal(await card.first().locator('.lk.locked').count(), 1, 'shows the lock');
  assert.ok(Number((await card.first().locator('.mp-pts b').textContent()).trim()) > 0, 'the locked game counts');
  assert.ok(await headerPts() > headerBefore, `an open game doesn't count until locked, so the lock raises the total (${headerBefore})`);
  await page.screenshot({ path: `${OUT}lock-done.png` });
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('league tab: every matchup of the week on top of Sleeper\'s own content; a matchup opens on the Matchup tab, a team on its Team tab', async () => {
  documentBody = LEAGUE_TAB.replace('<title>Sleeper</title>', `<title>Sleeper</title><script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>`);
  await startMidWeek();
  sleeper.legs = {};
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  await page.goto(`https://sleeper.com/leagues/${LEAGUE}/league`);
  const cards = page.locator(panel('.lg-match[data-open-matchup]'));
  await cards.first().waitFor({ timeout: 30000 });
  const legs = sleeper.legs[1];
  assert.equal(await cards.count(), new Set(legs.map((l) => l.matchup_id)).size, 'one card per matchup');
  // Yours first, marked; each card is the Matchup tab's header: two teams, scores, win chances.
  const mine = legs.find((l) => sleeper.rosters?.find((r) => r.roster_id === l.roster_id)?.owner_id === sleeper.me) ?? legs[0];
  assert.match(await cards.first().getAttribute('class'), /\bown\b/);
  assert.equal(await cards.first().getAttribute('data-open-matchup'), String(mine.roster_id));
  for (const card of await cards.all()) {
    assert.equal(await card.locator('.mu-team').count(), 2);
    assert.match(await card.innerText(), /\d+% WIN[\s\S]*VS[\s\S]*\d+% WIN/);
  }
  // Above them, the week's league median: its score so far and projection. Every
  // team over it now wears a medallion: as many as there are scores over the median.
  const bar = page.locator(panel('.lg-head + .median-bar'));
  assert.match(await bar.innerText(), /^M\s+League Median: (\d+\.\d\d)\s+Proj \d+\.\d\d\s+Win an extra matchup by scoring higher than the league median\.\s+Top 7 of 14 win$/);
  const medianNow = Number((await bar.innerText()).match(/League Median: (\d+\.\d\d)/)[1]);
  const scores = (await page.locator(panel('.lg-match .mu-pts')).allTextContents()).map(Number).filter(Number.isFinite);
  assert.equal(await page.locator(panel('.lg-match .mu-av .medal')).count(), scores.filter((p) => p > medianNow).length);
  for (const medal of await page.locator(panel('.lg-match .medal')).all()) assert.match(await medal.getAttribute('title'), /league median/);
  // Sleeper's own League tab content stays, under the matchups.
  assert.equal(await page.evaluate(() => {
    const host = document.querySelector('#sleeper-nba-panel');
    return host.parentElement.className === 'league-tab-container' && host.nextElementSibling.className === 'panel-row';
  }), true);
  // The "League is full" teams list is gone; our standings are in its place, sortable by a click on a header.
  assert.equal(await page.locator('.league-members-container').isVisible(), false);
  const standingsHead = await page.locator(panel('.standings thead th')).allTextContents();
  assert.deepEqual(standingsHead.map((t) => t.replace(/[▲▼]/g, '').trim()), ['#', 'Team', 'Record', 'PF', 'PA', 'Max PF', 'Waiver']);
  assert.equal(await page.locator(panel('.standings tbody tr:not(.playoff-cut)')).count(), 14);
  // The playoff line sits under the league's last playoff spot (its rules say how many), in rank order only.
  const playoffTeams = await page.evaluate(async (id) => (await (await fetch(`https://api.sleeper.app/v1/league/${id}`)).json()).settings.playoff_teams, LEAGUE);
  assert.equal(await page.locator(panel('.standings tbody tr.playoff-cut')).count(), 1);
  assert.equal(await page.locator(panel('.standings tbody tr.playoff-cut')).innerText(), `TOP ${playoffTeams} MAKE THE PLAYOFFS`);
  assert.equal(await page.locator(panel(`.standings tbody tr:nth-child(${playoffTeams}) + tr`)).getAttribute('class'), 'playoff-cut');
  await page.locator(panel('.standings')).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}league-standings.png`, fullPage: true });
  const column = async (i) => (await page.locator(panel(`.standings tbody tr td:nth-child(${i})`)).allTextContents()).map((t) => Number(t.trim().split(/\s+/)[0]));
  const sorted = (dir) => page.locator(panel(`.standings th[aria-sort="${dir}"] [data-sort="pf"]`)).waitFor();
  await page.locator(panel('.standings [data-sort="pf"]')).click();
  await sorted('descending');
  const pf = await column(4);
  assert.deepEqual(pf, [...pf].sort((a, b) => b - a), 'PF sorts most first');
  assert.equal(await page.locator(panel('.standings tbody tr.playoff-cut')).count(), 0, 'no playoff line once the order is by points');
  await page.locator(panel('.standings [data-sort="pf"]')).click();
  await sorted('ascending');
  assert.deepEqual(await column(4), [...pf].sort((a, b) => a - b), 'a second click flips it');
  await assertFitsAtWidths('League tab');
  // Record is centered under its header; the waiver amounts and spots pad so their digits line up in columns.
  const align = await page.evaluate(() => {
    const root = document.querySelector('#sleeper-nba-panel').shadowRoot;
    const mid = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
    const right = (el) => Math.round(el.getBoundingClientRect().right * 10) / 10;
    const cell = [...root.querySelectorAll('.standings tbody td.mid')];
    const spread = (els) => new Set(els.map(right)).size;
    return {
      off: Math.max(...cell.map((td) => Math.abs(mid(td) - mid(root.querySelector('.standings th.mid'))))),
      cells: cell.length,
      amtEdges: spread([...root.querySelectorAll('.standings .amt')]),
      posEdges: spread([...root.querySelectorAll('.standings .pos')]),
    };
  });
  assert.ok(align.cells > 1 && align.off < 1, `record centered under its header ${JSON.stringify(align)}`);
  assert.deepEqual([align.amtEdges, align.posEdges], [1, 1], `waiver digits share their columns ${JSON.stringify(align)}`);
  await page.locator(panel('.standings [data-sort="rank"]')).click();
  await page.locator(panel('.standings th[aria-sort="ascending"] [data-sort="rank"]')).waitFor();
  // A 14-team league's 7 matchups fit in Sleeper's tab without scrolling.
  const fit = await page.evaluate(() => {
    const host = document.querySelector('#sleeper-nba-panel');
    const list = host.shadowRoot.querySelector('.lg-list');
    const box = document.querySelector('.scrollbar-container').getBoundingClientRect();
    return { bottom: list.getBoundingClientRect().bottom - box.top, room: box.height, cards: list.children.length };
  });
  assert.equal(fit.cards, 7);
  assert.ok(fit.bottom <= fit.room, `all ${fit.cards} fit (${Math.round(fit.bottom)} of ${Math.round(fit.room)}px)`);
  await page.screenshot({ path: `${OUT}league-matchups.png` });
  // A team's name (or avatar, or owner) opens its Team tab; "My team" comes back. On a narrow
  // page Sleeper's tabs are icons with no name, each known only by its React key.
  await page.evaluate(() => document.querySelectorAll('.center-tab-selector .item-tab').forEach((tab) => {
    tab.__reactFiber$test = { key: tab.textContent, memoizedProps: { className: tab.className } };
    tab.textContent = '';
  }));
  const theirName = (await cards.nth(1).locator('.mu-team.theirs .team-name').textContent()).trim();
  await cards.nth(1).locator('.mu-team.theirs .team-name .team-link').click();
  await page.waitForURL(`**/leagues/${LEAGUE}/team`);
  await page.locator(panel('.team-card .team-name')).filter({ hasText: theirName }).waitFor({ timeout: 30000 });
  const back = page.locator(panel('.tools .my-team'));
  assert.match(await back.innerText(), /^←\s*My team$/);
  await page.screenshot({ path: `${OUT}team-someone-else.png` });
  // Arrow keys go through every team, A to Z, yours too, and stop at the first and the last.
  const teams = await page.evaluate(() => {
    const root = document.querySelector('#sleeper-nba-panel').shadowRoot;
    return [...root.querySelectorAll('.tp-menu [data-pick-roster]')].map((b) => b.querySelector('b').textContent.trim());
  });
  const shown = async () => (await page.locator(panel('.team-card .team-name')).textContent()).trim();
  const showing = (name) => page.locator(panel('.team-card .team-name')).filter({ hasText: name }).waitFor();
  const at = teams.indexOf(await shown());
  for (let i = at; i < teams.length - 1; i++) {
    await page.keyboard.press('ArrowDown');
    await showing(teams[i + 1]);
  }
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  assert.equal(await shown(), teams.at(-1), 'the last team stays');
  for (let i = teams.length - 1; i > 0; i--) {
    await page.keyboard.press('ArrowUp');
    await showing(teams[i - 1]);
  }
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  assert.equal(await shown(), teams[0], 'the first team stays');
  // Yours is on the way; from someone else's team, "My team" goes back.
  const myName = await page.evaluate((id) => document.querySelector('#sleeper-nba-panel').shadowRoot.querySelector(`.tp-menu [data-pick-roster="${id}"] b`).textContent.trim(), String(mine.roster_id));
  assert.ok(teams.includes(myName));
  if (teams[0] === myName) {
    await page.keyboard.press('ArrowDown');
    await showing(teams[1]);
  }
  await back.click();
  await page.locator(panel('.tools .my-team')).waitFor({ state: 'detached' });
  assert.equal(await page.locator(panel('.team-pick .tp-button')).getAttribute('data-roster'), String(mine.roster_id), 'your own team again');
  // Anywhere else on a matchup opens it on the Matchup tab, with that team on the left.
  await page.locator('.item-tab', { hasText: 'LEAGUE' }).click();
  await cards.first().waitFor({ timeout: 30000 });
  const other = cards.nth(1);
  const name = (await other.locator('.mu-team.mine .team-name').textContent()).trim();
  await other.locator('.mu-pts').first().click();
  await page.waitForURL(`**/leagues/${LEAGUE}/matchup`);
  const head = (sel) => panel(`.mu-head:not(.lg-match) ${sel}`);
  await page.locator(head('.mu-team.mine .team-name')).filter({ hasText: name }).waitFor({ timeout: 30000 });
  // On the Matchup tab too, the opponent's avatar opens their Team tab.
  const opponent = (await page.locator(head('.mu-team.theirs .team-name')).textContent()).trim();
  await page.locator(head('.mu-team.theirs .avatar.team-link')).click();
  await page.waitForURL(`**/leagues/${LEAGUE}/team`);
  await page.locator(panel('.team-card .team-name')).filter({ hasText: opponent }).waitFor({ timeout: 30000 });
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('team: locks a finished game from its cell, after asking', async () => {
  documentBody = LOGGED_IN;
  await startMidWeek();
  sleeper.legs = {};
  const myRoster = await openMyTeam(TEAM_URL);
  // Opened after the finished games, the extension never saw who was starting then: maybe lockable, dashed.
  await page.locator(panel('.day.game.lockable.maybe button.cell[data-lock]')).first().waitFor({ timeout: 30000 });
  assert.equal(await page.locator(panel('.day.game.lockable:not(.maybe)')).count(), 0);
  assert.match(await page.locator(panel('.day.game.lockable.maybe')).first().getAttribute('title'), /only if they were starting at tip-off/);
  await page.screenshot({ path: `${OUT}team-lock-unseen.png` });
  // Seen before and after tip-off: lockable for sure.
  await seenThroughTipOff('.card');
  const cell = page.locator(panel('.day.game.lockable:not(.maybe) button.cell[data-lock]')).first();
  await cell.waitFor({ timeout: 30000 });
  assert.equal(await page.locator(panel('.day.game.lockable.maybe')).count(), 0);
  const ref = await cell.getAttribute('data-lock');
  const [rosterId, playerId] = ref.split(':');
  assert.equal(Number(rosterId), myRoster.roster_id);
  const card = page.locator(panel('.card')).filter({ has: page.locator(`img.headshot[data-player="${playerId}"]`) });
  // Hovering asks.
  assert.equal(await cell.locator('.ask').isVisible(), false);
  await cell.hover();
  assert.equal(await cell.locator('.ask').innerText(), 'Lock?');
  assert.equal(await cell.locator('.when').isVisible(), false);
  await page.screenshot({ path: `${OUT}team-lock-hover.png` });
  // Clicking confirms in the cell; No backs out without saving.
  const before = sleeper.mutations.length;
  await cell.click();
  const confirming = page.locator(panel('.day.confirming'));
  const score = (await confirming.locator('.ask').innerText()).match(/^Lock\s+(\d+\.\d\d)\?$/)[1];
  assert.notEqual(score, '0.00', 'the finished game has stats');
  await page.screenshot({ path: `${OUT}team-lock-confirm.png` });
  await confirming.locator('button.no').click();
  await confirming.waitFor({ state: 'detached' });
  assert.equal(sleeper.mutations.length, before, 'nothing saved');
  // Yes locks it.
  await page.locator(panel(`button.cell[data-lock="${ref}"]`)).click();
  await page.locator(panel(`.day.confirming [data-lock-confirm="${ref}"]`)).click();
  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), new RegExp(`^Locked .+: ${score.replace('.', '\\.')}$`));
  assert.equal(sleeper.mutations.length, before + 1);
  const locks = JSON.parse(sleeper.mutations.at(-1).variables.starters_games);
  assert.ok(sleeper.finished.has(locks[playerId]), 'locks the finished game');
  await card.locator('.day.locked').waitFor();
  assert.equal(await card.locator('button.cell[data-lock]').count(), 0, 'nothing left to lock for them');
  // The PTS column: the locked score once, boxed in gold like its day cell.
  assert.equal((await card.locator('.week-pts.locked').textContent()).trim(), score);
  assert.equal(await card.locator('.week-pts.locked b').evaluate((el) => getComputedStyle(el).borderTopColor), 'rgb(255, 207, 58)');
  await page.screenshot({ path: `${OUT}team-lock-done.png` });
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

async function openMyTeam(url) {
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  const myRoster = rosters.find((r) => r.owner_id === sleeper.me);
  await page.goto(url);
  await pickRoster(myRoster.roster_id);
  await page.locator(panel('.taxi-head .hint')).waitFor({ timeout: 30000 });
  return myRoster;
}

// Shows a roster through the panel's team picker.
async function pickRoster(id) {
  await page.locator(panel('.team-pick .tp-button')).click();
  await page.locator(panel(`.tp-menu [data-pick-roster="${id}"]`)).click();
}

// Clicks bench players until one can trade with a taxi player; returns its id.
async function pickTaxiEligibleBenchPlayer() {
  const bench = page.locator(panel('.card button.slot.bn[data-spot^="b:"]'));
  for (let i = 0; i < await bench.count(); i++) {
    const ref = await bench.nth(i).getAttribute('data-spot');
    await bench.nth(i).click();
    await page.locator(panel(`.card.selected [data-spot="${ref}"]`)).waitFor();
    if (await page.locator(panel('.card.target button.slot.tx')).count()) return ref.slice(2);
    await page.keyboard.press('Escape');
    await page.locator(panel('.card.selected')).waitFor({ state: 'detached' });
  }
  return null;
}

test('taxi: before the season, an eligible bench player trades places with a taxi player', async () => {
  documentBody = LOGGED_IN;
  sleeper.midWeek = false;
  sleeper.beforeTipoff = true;
  const myRoster = await openMyTeam(TEAM_URL);
  assert.match(await shadowText('.taxi-head .hint'), /can move to taxi until the first game of the regular season tips off/);

  const benchId = await pickTaxiEligibleBenchPlayer();
  assert.ok(benchId, 'some bench player is taxi-eligible');
  const target = page.locator(panel('.card.target button.slot.tx[data-spot^="t:"]')).first();
  const taxiId = (await target.getAttribute('data-spot')).slice(2);
  await page.screenshot({ path: `${OUT}taxi-picking.png` });
  const before = sleeper.mutations.length;
  await target.click();

  await page.locator(panel('.notice.ok')).waitFor();
  const saved = sleeper.mutations.slice(before);
  assert.equal(saved.length, 1, 'only taxi changes; starters untouched');
  assert.match(saved[0].query, new RegExp(`roster_update_taxi\\(league_id: "${LEAGUE}", roster_id: ${myRoster.roster_id}, taxi: `));
  const taxi = JSON.parse(saved[0].query.match(/taxi: (\[[^\]]*\])/)[1]);
  assert.ok(taxi.includes(benchId) && !taxi.includes(taxiId), 'bench player in, taxi player out');
  assert.equal(taxi.length, myRoster.taxi.length);
  assert.ok(await page.locator(panel(`[data-spot="t:${benchId}"]`)).count(), 'shows on taxi');
  assert.ok(await page.locator(panel(`[data-spot="b:${taxiId}"]`)).count(), 'displaced player is on the bench');
  const message = await shadowText('.notice.ok');
  assert.match(message, /^Saved: /);
  assert.match(message, / to taxi\b/, 'says who went to taxi');
  assert.match(message, / to bench\b/, 'says who went to the bench');
  await page.screenshot({ path: `${OUT}taxi-saved.png` });

  // A reload reads rosters from Sleeper itself, not the CDN-cached public endpoint.
  await page.reload();
  await page.locator(panel(`[data-spot="t:${benchId}"]`)).waitFor({ timeout: 30000 });
  assert.ok(await page.locator(panel(`[data-spot="b:${taxiId}"]`)).count(), 'still on the bench after reload');
  sleeper.beforeTipoff = false;
  documentBody = LOGGED_OUT;
});

test('taxi: after the season tips off, nothing moves onto taxi', async () => {
  documentBody = LOGGED_IN;
  sleeper.rosters = null;
  await startMidWeek();
  await openMyTeam(TEAM_URL);
  assert.match(await shadowText('.taxi-head .hint'), /Taxi is locked for the season: players can only move up to the active roster/);
  assert.equal(await pickTaxiEligibleBenchPlayer(), null, 'no bench player can go to taxi');
  assert.equal(await page.locator(panel('.card button.slot.tx')).count(), 0, 'roster is full, so taxi players have nowhere to go');
  assert.equal(await page.locator(panel('.card span.slot.tx')).count(), 3);
  await page.locator('#sleeper-nba-panel').evaluate((h) => {
    const head = h.shadowRoot.querySelector('.taxi-head');
    h.shadowRoot.querySelector('.body').scrollTop = head.offsetTop - 120;
  });
  await page.screenshot({ path: `${OUT}taxi-locked.png` });
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

// Free agents for the Players tab stand-in: active NBA players on no roster in the league.
async function freeAgents(n) {
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)).json();
  const rostered = new Set(rosters.flatMap((r) => r.players || []));
  const players = await (await fetch('https://api.sleeper.app/v1/players/nba')).json();
  return Object.entries(players)
    .filter(([id, p]) => p.active && p.team && p.fantasy_positions?.length && !rostered.has(id))
    .slice(0, n)
    .map(([id, p]) => ({ id, name: p.full_name }));
}

const dialogText = (sel) => page.locator(dialog(sel)).textContent();

test('waivers: W on the Players tab opens a bid dialog and places a FAAB bid', async () => {
  sleeper.midWeek = false;
  sleeper.rosters = null;
  sleeper.claims = [];
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  const [waiverPlayer, freeAgent] = await freeAgents(2);
  documentBody = playersTab([{ ...waiverPlayer, status: 'waiver' }, { ...freeAgent, status: 'free_agent' }]);
  await page.goto(PLAYERS_URL);
  await page.waitForFunction((id) => document.documentElement.dataset.snpNbaLeague === id, LEAGUE, { timeout: 30000 });
  assert.equal(await page.locator('#sleeper-nba-panel').count(), 0, 'no panel on the Players tab');

  await page.locator(`[data-player="${waiverPlayer.id}"] .button-text`).click();
  await page.locator(dialog('.dp-row[data-drop]')).first().waitFor({ timeout: 30000 });
  assert.equal(await page.evaluate(() => window.__sleeperToasts), 0, "Sleeper's own handler never sees the click");
  assert.match(await dialogText('.dialog-head'), new RegExp(`Make Waiver Bid\\s*Bid for ${waiverPlayer.name}`));
  assert.match(await dialogText('.banner'), /Your roster is full, please select a player to drop/);
  assert.match(await dialogText('.bid-form'), /\(\$\d+ remaining\)/);
  // This failed once in a full run and never again in 35 more; if it recurs, the message says where focus was.
  const focus = await page.locator(dialog('[data-bid]')).evaluate((el) => ({
    focused: el === el.getRootNode().activeElement,
    pageHasFocus: document.hasFocus(),
    documentActive: `${document.activeElement?.tagName}#${document.activeElement?.id}`,
    layerActive: el.getRootNode().activeElement?.outerHTML?.slice(0, 80) ?? null,
    layers: document.querySelectorAll('#sleeper-nba-dialog').length,
  }));
  assert.equal(focus.focused, true, `bid input focused: ${JSON.stringify(focus)}`);

  await page.locator(dialog('[data-action="submit-claim"]')).click();
  assert.match(await dialogText('.dialog-errors'), /You must select 1 player to drop/);

  const drop = page.locator(dialog('.dp-row[data-drop]')).filter({ has: page.locator('.slot.bn') }).first();
  const dropId = await drop.getAttribute('data-drop');
  await drop.click();
  await page.locator(dialog(`.dp-row.selected[data-drop="${dropId}"]`)).waitFor();
  await page.locator(dialog('[data-bid]')).fill('7');
  await page.screenshot({ path: `${OUT}waiver-bid.png` });
  const before = sleeper.mutations.length;
  await page.locator(dialog('[data-bid]')).press('Enter');

  await page.locator(dialog('.notice.ok')).waitFor();
  assert.equal(await page.locator(dialog('.dialog')).count(), 0, 'dialog closes');
  assert.match(await dialogText('.notice.ok'), new RegExp(`^\\$7 bid placed for ${waiverPlayer.name} \\(dropping .+\\)$`));
  const { query, variables } = sleeper.mutations[before];
  assert.match(query, new RegExp(`submit_waiver_claim\\(league_id: "${LEAGUE}", k_adds: \\$k_adds`));
  const myRoster = sleeper.rosters.find((r) => r.owner_id === sleeper.me);
  assert.deepEqual(variables, {
    k_adds: [waiverPlayer.id], v_adds: [myRoster.roster_id],
    k_drops: [dropId], v_drops: [myRoster.roster_id],
    k_settings: ['waiver_bid'], v_settings: [7],
  });
  await page.screenshot({ path: `${OUT}waiver-placed.png` });
});

test('waivers: the Team tab lists pending claims to rebid or cancel', async () => {
  documentBody = LOGGED_IN;
  await page.goto(TEAM_URL);
  const myRoster = sleeper.rosters.find((r) => r.owner_id === sleeper.me);
  await pickRoster(myRoster.roster_id);
  const button = page.locator(panel('button.waivers'));
  await page.waitForFunction(() => /1/.test(document.querySelector('#sleeper-nba-panel')?.shadowRoot.querySelector('button.waivers .count')?.textContent), null, { timeout: 30000 });
  await button.click();
  await page.locator(dialog('.claim')).waitFor();
  assert.match(await dialogText('.claim'), /\+.+−/s, 'shows the add and the drop');
  const [claim] = sleeper.claims;
  assert.equal(await page.locator(dialog(`[data-claim-bid="${claim.transaction_id}"]`)).inputValue(), '7');
  await page.screenshot({ path: `${OUT}waiver-claims.png` });

  await page.locator(dialog(`[data-claim-bid="${claim.transaction_id}"]`)).fill('9');
  await page.locator(dialog(`[data-claim-save="${claim.transaction_id}"]`)).click();
  await page.locator(dialog('.notice.ok')).waitFor();
  assert.match(await dialogText('.notice.ok'), /is now \$9$/);
  const update = sleeper.mutations.at(-1);
  assert.match(update.query, new RegExp(`update_waiver_claim\\(league_id: "${LEAGUE}", transaction_id: "${claim.transaction_id}", leg: 1,`));
  assert.deepEqual(update.variables, { k_settings: ['waiver_bid'], v_settings: [9] });
  assert.equal(await page.locator(dialog(`[data-claim-bid="${claim.transaction_id}"]`)).inputValue(), '9');

  const before = sleeper.mutations.length;
  await page.locator(dialog(`[data-claim-cancel="${claim.transaction_id}"]`)).click();
  await page.locator(dialog('[data-claim-cancel-keep]')).click();
  await page.locator(dialog(`[data-claim-cancel="${claim.transaction_id}"]`)).waitFor();
  assert.equal(sleeper.mutations.length, before, 'Keep leaves the claim alone');
  await page.locator(dialog(`[data-claim-cancel="${claim.transaction_id}"]`)).click();
  assert.match(await dialogText('.claim-actions.confirm'), /Cancel this claim\?/);
  await page.screenshot({ path: `${OUT}waiver-cancel-confirm.png` });
  await page.locator(dialog(`[data-claim-cancel-confirm="${claim.transaction_id}"]`)).click();
  await page.locator(dialog('.dialog-body')).filter({ hasText: 'No pending claims' }).waitFor();
  assert.match(sleeper.mutations.at(-1).query, new RegExp(`cancel_waiver_claim\\(league_id: "${LEAGUE}", leg: 1, transaction_id: "${claim.transaction_id}"\\)`));
  await page.keyboard.press('Escape');
  await page.locator(dialog('.dialog')).waitFor({ state: 'detached' });
  assert.equal(await page.locator(panel('button.waivers .count')).count(), 0, 'no pending claims left');
});

test('waivers: ADD on a free agent adds them right away, with a drop', async () => {
  const [, freeAgent] = await freeAgents(2);
  documentBody = playersTab([{ ...freeAgent, status: 'free_agent' }]);
  await page.goto(PLAYERS_URL);
  await page.waitForFunction((id) => document.documentElement.dataset.snpNbaLeague === id, LEAGUE, { timeout: 30000 });
  await page.locator(`[data-player="${freeAgent.id}"]`).click();
  await page.locator(dialog('.dp-row[data-drop]')).first().waitFor({ timeout: 30000 });
  assert.match(await dialogText('.dialog-head'), new RegExp(`Add Player\\s*Add ${freeAgent.name} to your roster`));
  assert.equal(await page.locator(dialog('[data-bid]')).count(), 0, 'no bid for a free agent');
  const drop = page.locator(dialog('.dp-row[data-drop]:not(:disabled)')).filter({ has: page.locator('.slot.bn') }).first();
  const dropId = await drop.getAttribute('data-drop');
  await drop.click();
  await page.locator(dialog('[data-action="submit-claim"]')).click();
  await page.locator(dialog('.notice.ok')).waitFor();
  assert.match(await dialogText('.notice.ok'), new RegExp(`^Added ${freeAgent.name} \\(dropping .+\\)$`));
  const { query, variables } = sleeper.mutations.at(-1);
  assert.match(query, /league_create_transaction\(league_id: "\d+", type: "free_agent", k_adds: \$k_adds/);
  assert.deepEqual(variables.k_adds, [freeAgent.id]);
  assert.deepEqual(variables.k_drops, [dropId]);
  const myRoster = sleeper.rosters.find((r) => r.owner_id === sleeper.me);
  assert.ok(myRoster.players.includes(freeAgent.id) && !myRoster.players.includes(dropId), 'roster updated');
  documentBody = LOGGED_OUT;
});

test('IR: Out players move onto IR from the bench or the lineup', async () => {
  documentBody = LOGGED_IN;
  sleeper.midWeek = false;
  sleeper.rosters = null;
  sleeper.legs = {};
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/rosters`)).json();
  const myRoster = rosters.find((r) => r.owner_id === sleeper.me);
  await seedLegs(1);
  const starters = sleeper.legs[1].find((l) => l.roster_id === myRoster.roster_id).starters;
  const benchId = myRoster.players.find((id) => !starters.includes(id) && !(myRoster.taxi || []).includes(id) && !(myRoster.reserve || []).includes(id));
  const starterId = starters[0];
  sleeper.injured = new Set([benchId, starterId]);

  await page.goto(TEAM_URL);
  await pickRoster(myRoster.roster_id);
  await page.locator(panel('[data-action="refresh"]')).click(); // refetch players with the injuries
  await page.locator(panel('.ir-head .hint')).waitFor({ timeout: 30000 });
  assert.match(await shadowText('.ir-head .hint'), /IR, Out, DTD and DNR players can move to IR\./);

  const before = sleeper.mutations.length;
  await page.locator(panel(`[data-spot="b:${benchId}"]`)).click();
  await page.locator(panel('.card.target button.slot.ir[data-spot="re:0"]')).click();
  await page.locator(panel('.notice.ok')).waitFor();
  assert.match(await shadowText('.notice.ok'), / to IR$/);
  const benchMoves = sleeper.mutations.slice(before);
  assert.equal(benchMoves.length, 1, 'bench to IR only saves IR');
  assert.match(benchMoves[0].query, new RegExp(`roster_update_reserve\\(league_id: "${LEAGUE}", roster_id: ${myRoster.roster_id}, reserve: \\["${benchId}"\\]\\)`));
  await page.locator(panel(`[data-spot="r:${benchId}"]`)).waitFor();
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });

  const mid = sleeper.mutations.length;
  await page.locator(panel('[data-spot="s:0"]')).click();
  await page.locator(panel('.card.target button.slot.ir[data-spot="re:0"]')).click();
  await answerScoreAsk();
  await page.locator(panel('.notice.ok')).waitFor();
  const starterMoves = sleeper.mutations.slice(mid);
  assert.deepEqual(starterMoves.map((m) => m.query.match(/mutation (\w+)/)[1]), ['update_matchup_leg', 'roster_update_reserve'],
    'the starter leaves the lineup before going on IR');
  assert.match(starterMoves[0].query, /starters: \["0",/);
  await page.locator(panel(`[data-spot="r:${starterId}"]`)).waitFor();
  await page.locator(panel(".ir-head")).evaluate((h) => h.scrollIntoView());
  await page.screenshot({ path: `${OUT}ir-moved.png` });

  await page.reload();
  await page.locator(panel(`[data-spot="r:${starterId}"]`)).waitFor({ timeout: 30000 });
  assert.ok(await page.locator(panel(`[data-spot="r:${benchId}"]`)).count(), 'both stay on IR after reload');
  sleeper.injured = new Set();
  documentBody = LOGGED_OUT;
});

test('player card: clicking a player opens bio, game logs, career, news and depth chart', async () => {
  documentBody = LOGGED_OUT;
  await page.goto(TEAM_URL);
  const name = page.locator(panel('.card button.name')).first();
  await name.waitFor({ timeout: 30000 });
  const playerName = await name.textContent();
  await name.click();
  await page.locator(dialog('.pc')).waitFor();
  // Loading must not move what's on screen. The card re-renders from fresh HTML, which the
  // layout-shift API can't see, so track where the Career heading sits whenever it's visible.
  await page.evaluate(() => {
    // Moves where the heading was on screen before or after: [from, to] in px from the top of the column.
    window.__careerMoves = [];
    let last = null;
    const tick = () => {
      const root = document.querySelector('#sleeper-nba-dialog')?.shadowRoot;
      const main = root?.querySelector('.pc-main');
      const head = [...(root?.querySelectorAll('.pc-main h2') || [])].find((h) => h.textContent === 'Career');
      if (main && head) {
        const top = Math.round(head.getBoundingClientRect().top - main.getBoundingClientRect().top);
        const visible = (y) => y < main.clientHeight;
        if (last != null && top !== last && (visible(last) || visible(top))) window.__careerMoves.push([last, top]);
        last = top;
      }
      if (window.__careerMoves) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  assert.equal(await page.locator(dialog('h2.pc-name')).textContent(), playerName);
  await page.locator(dialog('.pc-item-value')).first().filter({ hasText: /^\d+$/ }).waitFor({ timeout: 15000 });
  const bio = await page.locator(dialog('.pc-bio')).textContent();
  assert.match(bio, /Age\s*\d+\s*Height\s*\d'\d+"\s*Weight\s*\d+\s*lbs\s*College/);
  // Exp sits in the career strip, right before the draft it dates.
  assert.deepEqual(await page.locator(dialog('.pc-career .pc-label')).allTextContents(), ['Exp', 'Draft', 'Contract']);
  assert.match(await page.locator(dialog('.pc-exp .pc-ranks')).textContent(), /^(Rookie|\d+ ?yrs?)$/);
  // The real-life draft, from ESPN through the service worker: a placeholder, then the pick (or "Undrafted").
  const draft = page.locator(dialog('.pc-draft .pc-ranks'));
  // Nothing moves when ESPN answers: the body below and the blocks beside keep their place.
  const places = () => page.evaluate(() => { const r = document.querySelector('#sleeper-nba-dialog').shadowRoot; return ['.pc-hero', '.pc-body', '.pc-exp', '.pc-draft', '.pc-contract'].map((s) => { const b = r.querySelector(s).getBoundingClientRect(); return [s, b.x, b.y, b.width, b.height]; }); });
  const before = await places();
  await page.waitForFunction(() => {
    const block = document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('.pc-draft');
    return block && !block.querySelector('.pc-loading');
  }, null, { timeout: 30000 });
  assert.deepEqual(await places(), before, 'the card does not shift when ESPN answers');
  assert.match((await draft.textContent()).trim(), /^(Rd \d+ · Pk \d+([A-Z]+ · )?\d{4}|\d{4}[A-Z]*|Undrafted)$/, 'ESPN matched the player');
  assert.match(await page.locator(dialog('.pc-draft')).getAttribute('data-tone'), /^(fresh|recent|dated|old)$/);
  // And the contract beside it: when he's a free agent, years left, pay, since when.
  await page.waitForFunction(() => !document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('.pc-contract .pc-loading'), null, { timeout: 30000 });
  assert.match((await page.locator(dialog('.pc-contract .pc-val')).textContent()).trim(), /^FA 20\d\d(Contract year)?$/);
  assert.match((await page.locator(dialog('.pc-contract .pc-sub')).textContent()).trim(), /^(\d yrs left)?( · )?(\$[\d.]+[MK])?( · )?(since 20\d\d-\d\d)?$/);
  assert.match(await page.locator(dialog('.pc-contract')).getAttribute('data-tone'), /^(expiring|soon|settled)$/);
  // Inside the card, the small line under the year included, not past its edge,
  // even beside a long college (which gives way with an ellipsis).
  const edge = await page.locator(dialog('.pc-hero')).boundingBox();
  for (const college of [null, 'South Carolina State University']) {
    if (college) await page.evaluate((text) => { document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('.pc-item.college .pc-item-value span').textContent = text; }, college);
    const right = await draft.evaluate((el) => Math.max(...[...el.querySelectorAll('span, b')].map((c) => c.getBoundingClientRect().right)));
    assert.ok(right <= edge.x + edge.width, `the draft fits with ${college || 'the college'} (${Math.round(right)} of ${Math.round(edge.x + edge.width)}px)`);
  }
  // The card redraws as each part lands, so a clip of the page rather than of the (replaced) element.
  await page.screenshot({ path: `${OUT}player-card-draft.png`, clip: await page.locator(dialog('.pc-hero')).boundingBox() });
  assert.match(await page.locator(dialog('.pc-number')).textContent(), /[A-Z0-9 ]+( #\d+)?/);

  // This season: upcoming games with projections; last season: played games, heat-shaded.
  await page.locator(dialog('.pc-table.log tbody tr td.opp')).first().waitFor({ timeout: 15000 });
  assert.match(await page.locator(dialog('.pc-table.log tbody tr')).first().textContent(), /\d+\.\d\d/);
  const tabs = page.locator(dialog('.pc-seasons button'));
  await page.waitForFunction(() => document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelectorAll('.pc-seasons button').length > 1, null, { timeout: 15000 });
  await tabs.nth(1).click();
  await page.locator(dialog('.pc-seasons button.on')).filter({ hasText: await tabs.nth(1).textContent() }).waitFor();
  await page.locator(dialog('.pc-table.log td[style*="background"]')).first().waitFor({ timeout: 15000 });
  assert.ok(await page.locator(dialog('.pc-table.career tbody tr td.fpts')).count() >= 1, 'career has at least one season');
  const moves = await page.evaluate(() => { const m = window.__careerMoves; window.__careerMoves = null; return m; });
  assert.deepEqual(moves, [], 'nothing on screen moves while game logs load');

  await page.locator(dialog('.pc-news:not(.skeleton) h3')).first().waitFor({ timeout: 15000 });
  await page.locator(dialog('.pc-depth-row li.me')).waitFor({ timeout: 15000 });
  assert.equal(await page.locator(dialog('.pc-depth-row li.me')).textContent(), playerName);
  assert.match(await page.locator(dialog('.pc-main')).textContent(), /Transaction History\s*Log in to Sleeper/);
  await page.screenshot({ path: `${OUT}player-card.png` });
  await page.locator(dialog('.pc-main')).evaluate((m) => { m.scrollTop = m.scrollHeight; });
  await page.screenshot({ path: `${OUT}player-card-bottom.png` });

  // The depth chart: the position sits on its first player's line, and a teammate opens as a new tab.
  await page.locator(dialog('.pc-depth-row:not(.skeleton)')).first().scrollIntoViewIfNeeded();
  const lines = await page.locator(dialog('.pc-depth-row:not(.skeleton)')).evaluateAll((rows) => rows.map((row) => {
    const base = (el) => { const r = document.createRange(); r.selectNodeContents(el); return Math.round(r.getBoundingClientRect().bottom); };
    return Math.abs(base(row.querySelector('.pos')) - base(row.querySelector('li')));
  }));
  assert.ok(lines.every((d) => d <= 2), `positions line up with their first player (${lines})`);
  await page.locator(dialog('.pc-side')).screenshot({ path: `${OUT}player-card-depth.png` });
  const mate = page.locator(dialog('.pc-depth-row li button')).first();
  const mateName = await mate.textContent();
  await mate.click();
  await page.waitForFunction((n) => document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('h2.pc-name')?.textContent === n, mateName);
  assert.equal(await page.locator(dialog('.pc-tab')).count(), 2, 'the teammate is a second tab');

  await page.keyboard.press('Escape');
  await page.locator(dialog('.pc')).waitFor({ state: 'detached' });
});

test('player card: a trade lists both sides, a pick says what it became, and a player in it opens over the card', async () => {
  documentBody = LOGGED_IN;
  // The league's finished 2026 draft: roster 5's first-round slot picked Yaxel Lendeborg 12th.
  sleeper.history = (id) => [{
    status: 'complete', type: 'trade', created: 1752514206707, transaction_id: 't1', roster_ids: [5, 12],
    adds: { [id]: 12, 2086: 5 }, drops: { [id]: 5, 2086: 12 }, draft_picks: ['5,2026,1,12,5'],
  }];
  try {
    await page.goto(TEAM_URL);
    const name = page.locator(panel('.card button.name')).first();
    await name.waitFor({ timeout: 30000 });
    const playerName = await name.textContent();
    await name.click();
    await page.locator(dialog('.pc-trade')).waitFor({ timeout: 15000 });
    const sides = await page.locator(dialog('.pc-trade-side')).allTextContents();
    assert.equal(sides.length, 2);
    assert.match(sides.join('|'), /Tyler Herro/);
    const became = page.locator(dialog('.pc-became'));
    await became.waitFor({ timeout: 15000 });
    assert.match(await became.textContent(), /Yaxel Lendeborg\s*1\.12/);
    await page.locator(dialog('.pc-main')).evaluate((m) => { m.scrollTop = m.scrollHeight; });
    await page.screenshot({ path: `${OUT}player-card-trade.png` });
    // A new tab in the same card: the first player's tab stays beside it and brings them back.
    await page.locator(dialog('.pc-became button.pc-chip')).click();
    await page.waitForFunction(() => document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('h2.pc-name')?.textContent === 'Yaxel Lendeborg');
    assert.equal(await page.locator(dialog('.pc-tab')).count(), 2);
    await page.screenshot({ path: `${OUT}player-card-tabs.png`, clip: { x: 0, y: 0, width: 1440, height: 300 } });
    await page.locator(dialog('button.pc-tab')).click();
    await page.waitForFunction((n) => document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('h2.pc-name')?.textContent === n, playerName);
    // Closing a tab shows its neighbor; the last one closes the card.
    await page.locator(dialog('.pc-tab.on .close')).click();
    await page.waitForFunction(() => document.querySelector('#sleeper-nba-dialog').shadowRoot.querySelector('h2.pc-name')?.textContent === 'Yaxel Lendeborg');
    await page.locator(dialog('.pc-tab.on .close')).click();
    await page.locator(dialog('.pc')).waitFor({ state: 'detached' });
  } finally {
    sleeper.history = null;
    documentBody = LOGGED_OUT;
  }
});

test('player card: opens from the Players and Trend tabs instead of Sleeper\'s card', async () => {
  documentBody = LOGGED_OUT;
  const [first, second] = await freeAgents(2);
  documentBody = playersTab([{ ...first, status: 'waiver' }, { ...second, status: 'free_agent', trend: true }]);
  await page.goto(PLAYERS_URL);
  await page.waitForFunction((id) => document.documentElement.dataset.snpNbaLeague === id, LEAGUE, { timeout: 30000 });
  for (const p of [first, second]) {
    await page.locator('.player-meta-container, .player-details').filter({ hasText: p.name }).click();
    await page.locator(dialog('h2.pc-name')).filter({ hasText: p.name }).waitFor({ timeout: 30000 });
    await page.keyboard.press('Escape');
    await page.locator(dialog('.pc')).waitFor({ state: 'detached' });
  }
  assert.equal(await page.evaluate(() => window.__sleeperCards), 0, "Sleeper's own card never opens");
  documentBody = LOGGED_OUT;
});


// Sleeper's Trend list (from its web bundle, 2026-11-11), reduced to its stateful component: the adds
// and drops it loads a moment after mounting, the two it draws (narrowed by its position filter), and
// every player by id as a prop. Each row shows its rank in the list drawn.
const trendTab = (adds, drops, players) => `<!doctype html><meta charset="utf-8"><title>Sleeper</title>
<div class="trending-list2"><div class="trending-container up"></div><div class="trending-container last down"></div></div>
<script>
  const el = document.querySelector('.trending-list2');
  const list = {
    props: { playerInfoMap: ${JSON.stringify(players)}, getTrendingPlayers() {} },
    state: { adds: [], drops: [], filteredAdds: [], filteredDrops: [] },
    setState(patch) {
      Object.assign(this.state, patch);
      for (const [side, rows] of [['up', this.state.filteredAdds], ['down', this.state.filteredDrops]]) {
        el.querySelector('.' + side).innerHTML = rows.map((t, i) => {
          const p = this.props.playerInfoMap[t.player_id];
          return '<div class="trending-list-item"><div class="rank">' + (i + 1) + '</div><div class="position">' + p.position + '</div></div>';
        }).join('');
      }
    },
  };
  window.__trend = list;
  el.__reactInternalInstance$test = { memoizedProps: { className: 'trending-list2' }, return: { memoizedProps: list.props, stateNode: list } };
  const adds = ${JSON.stringify(adds)};
  const drops = ${JSON.stringify(drops)};
  setTimeout(() => list.setState({ adds, drops, filteredAdds: adds, filteredDrops: drops }), 300);
</script>`;

test('Trend tab: players the league has no slot for (a defense, a kicker) are left out, and the rest keep their order', async () => {
  const players = {
    1: { player_id: '1', position: 'WR', fantasy_positions: ['WR'] },
    2: { player_id: '2', position: 'K', fantasy_positions: ['K'] },
    BAL: { player_id: 'BAL', position: 'DEF', fantasy_positions: ['DEF'] },
    4: { player_id: '4', position: 'QB', fantasy_positions: ['QB'] },
    5: { player_id: '5', position: 'TE', fantasy_positions: null },
  };
  const trend = (ids) => ids.map((id, i) => ({ player_id: String(id), count: 1000 - i }));
  const body = trendTab(trend([1, 'BAL', 4, 2, 5]), trend(['BAL', 2, 4]), players);
  const shown = (side) => page.locator(`.${side} .trending-list-item`).evaluateAll((rows) => rows.map((r) => `${r.querySelector('.rank').textContent} ${r.querySelector('.position')?.textContent}`));
  // The NBA league starts anyone (a UTIL slot): Sleeper's list as it is.
  documentBody = body;
  await page.goto(`https://sleeper.com/leagues/${LEAGUE}/trend`);
  await page.waitForFunction((id) => document.documentElement.dataset.snpNbaLeague === id, LEAGUE, { timeout: 30000 });
  await page.waitForTimeout(800);
  assert.deepEqual(await shown('down'), ['1 DEF', '2 K', '3 QB']);
  // The NFL league has QB, RB, WR, TE, FLEX and SUPER_FLEX: no defense, no kicker.
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}`)).json();
  assert.ok(!league.roster_positions.includes('DEF') && !league.roster_positions.includes('K'), 'the test league has neither slot');
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/trend`);
  await page.waitForFunction(() => window.__trend.state.adds.length === 3, null, { timeout: 30000 });
  assert.deepEqual(await shown('up'), ['1 WR', '2 QB', '3 TE'], 'ranked again without them; a player with no fantasy positions goes by position');
  assert.deepEqual(await shown('down'), ['1 QB']);
  // Sleeper's position filter narrows the list the component holds, so "ALL" brings none of them back.
  await page.evaluate(() => window.__trend.setState({ filteredAdds: window.__trend.state.adds, filteredDrops: window.__trend.state.drops }));
  assert.deepEqual(await shown('down'), ['1 QB']);
  documentBody = LOGGED_OUT;
});


test('sidebar: each league opens on the tab you were last on in it, any sport', async () => {
  documentBody = leagueNav;
  const path = () => new URL(page.url()).pathname;
  // Each visit is remembered within half a second.
  const visit = async (url) => {
    await page.goto(url);
    await page.waitForTimeout(700);
  };
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/matchup`);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('snp:league-page:')).forEach((k) => localStorage.removeItem(k)));
  await visit(`https://sleeper.com/leagues/${NFL_LEAGUE}/matchup`);
  // Never been on the NBA league: from a Matchup tab it opens on its Matchup tab.
  await page.locator('[data-sport=nba] .league-title').click();
  assert.equal(path(), `/leagues/${LEAGUE}/matchup`);
  assert.deepEqual(await page.evaluate(() => [window.__selected, window.__sleeperNav]), [[LEAGUE], []], 'through Sleeper\'s router, not its link');
  await visit(`https://sleeper.com/leagues/${LEAGUE}/players`);
  // Back and forth: each league where you left it, NFL included.
  await page.locator('[data-sport=nfl]').click();
  assert.equal(path(), `/leagues/${NFL_LEAGUE}/matchup`);
  await page.waitForTimeout(700);
  await page.locator('[data-sport=nba]').click();
  assert.equal(path(), `/leagues/${LEAGUE}/players`);
  await visit(`https://sleeper.com/leagues/${NFL_LEAGUE}/trend`);
  await page.locator('[data-sport=nba]').click();
  assert.equal(path(), `/leagues/${LEAGUE}/players`);
  await page.waitForTimeout(700);
  await page.locator('[data-sport=nfl]').click();
  assert.equal(path(), `/leagues/${NFL_LEAGUE}/trend`);
  assert.deepEqual(await page.evaluate(() => window.__sleeperNav), [], 'never Sleeper\'s own link');
  // Nothing remembered, and not from a Matchup tab: Sleeper's own navigation.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('snp:league-page:')).forEach((k) => localStorage.removeItem(k)));
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/league`);
  await page.evaluate(() => localStorage.removeItem('snp:league-page:${LEAGUE}'));
  await page.locator('[data-sport=nba]').click();
  assert.equal(path(), `/leagues/${LEAGUE}`);
  assert.deepEqual(await page.evaluate(() => window.__sleeperNav), ['nba']);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('snp:league-page:')).forEach((k) => localStorage.removeItem(k)));
  documentBody = LOGGED_OUT;
});

test('sidebar: an NBA league shows your matchup this week under its name, as Sleeper does for an NFL league', async () => {
  documentBody = leagueNav.replace('<title>Sleeper</title>', `<title>Sleeper</title><script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>`);
  await startMidWeek();
  sleeper.legs = {};
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}/users`)).json();
  sleeper.me = users.find((u) => u.display_name === 'louhow').user_id;
  // From another league's page: loaded for the sidebar alone.
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/trend`);
  const nba = page.locator('[data-sport=nba]');
  const ours = nba.locator('.nav-league-matchup[data-snp]');
  await ours.waitFor({ timeout: 30000 });
  assert.equal(await nba.locator('.format-container').isVisible(), false, "Sleeper's format line makes way");
  // Sleeper's own markup, so its styles draw it: names, then each side's points and projection.
  const read = () => ours.evaluate((el) => [...el.querySelectorAll('.small-text, .vs, .score, .projections')].map((x) => x.textContent));
  const shown = await read();
  const mine = sleeper.rosters.find((r) => r.owner_id === sleeper.me);
  const myLeg = sleeper.legs[1].find((l) => l.roster_id === mine.roster_id);
  const theirs = sleeper.legs[1].find((l) => l.matchup_id === myLeg.matchup_id && l !== myLeg);
  const name = (rosterId) => {
    const u = users.find((x) => x.user_id === sleeper.rosters.find((r) => r.roster_id === rosterId).owner_id);
    return u?.metadata?.team_name || u?.display_name;
  };
  assert.deepEqual(shown.slice(0, 3), [name(mine.roster_id), 'vs.', name(theirs.roster_id)]);
  for (const v of shown.slice(3)) assert.match(v, /^(\d+\.\d\d|–)$/);
  assert.notEqual(shown[4], '157.23', "added up, never the leg's frozen projection");
  assert.equal(await page.locator('[data-sport=nfl] [data-snp]').count(), 0, "an NFL league keeps Sleeper's own");
  assert.equal(await page.locator('[data-sport=nfl] .nav-league-matchup').isVisible(), true);
  // Every line gets the win bar under its scores, as on the mobile app's home screen: Sleeper's own
  // NFL line from the numbers on it (86.98 of 100.21 against 54.10 of 92.40: ahead, so green), and ours.
  const nflBar = page.locator('[data-sport=nfl] .nav-league-matchup .snp-win');
  await nflBar.waitFor();
  assert.match(await nflBar.textContent(), /^\d+%$/);
  assert.match(await nflBar.getAttribute('class'), /\bup\b/);
  const nbaBar = nba.locator('.nav-league-matchup .snp-win');
  assert.match(await nbaBar.textContent(), /^\d+%$/);
  const pct = parseInt(await nbaBar.textContent(), 10);
  assert.match(await nbaBar.getAttribute('class'), pct >= 50 ? /\bup\b/ : /\bdown\b/, 'green ahead, red behind');
  assert.equal(await nbaBar.locator('b').evaluate((el) => el.style.width), `${pct}%`);
  // Its league opened: the session's numbers, the same.
  await page.goto(`https://sleeper.com/leagues/${LEAGUE}/matchup`);
  await page.locator(panel('.mu-head')).waitFor({ timeout: 30000 });
  await ours.waitFor();
  assert.deepEqual(await read(), shown);
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('sidebar: a chopped league shows your rank and safe chance where an opponent would be', async () => {
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${CHOP_LEAGUE}/rosters`)).json();
  const alive = rosters.filter((r) => !r.settings?.eliminated);
  sleeper.me = alive[0].owner_id;
  documentBody = leagueNav.replace('<title>Sleeper</title>', `<title>Sleeper</title><script>localStorage.setItem('token', '${FAKE_TOKEN}')</script>`);
  // From another league's page: loaded for the sidebar alone.
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/trend`);
  const chop = page.locator('[data-sport=chop]');
  await chop.locator('.snp-chop-rank').waitFor({ timeout: 30000 });
  assert.match(await chop.locator('.snp-chop-rank').textContent(), new RegExp(`^\\d+(st|nd|rd|th) / ${alive.length}$`));
  assert.match(await chop.locator('.nav-league-matchup .snp-win').textContent(), /^\d+% safe$/);
  // Sleeper's empty opponent side ("vs." and "- 0.00") makes way; your own points stay.
  assert.equal(await chop.locator('.right-score').isVisible(), false);
  assert.equal(await chop.locator('.vs').isVisible(), false);
  assert.equal(await chop.locator('.left-score .score').textContent(), '128.92');
  await page.locator('#nav').screenshot({ path: `${OUT}sidebar.png` });
  documentBody = LOGGED_OUT;
});

test('optimize lineup: proposes changes, guards green scores, and saves only once applied', async () => {
  documentBody = LOGGED_IN;
  sleeper.rosters = null;
  await startMidWeek();
  const myRoster = await openMyTeam(TEAM_URL);
  const leg = sleeper.legs[1].find((l) => l.roster_id === myRoster.roster_id);
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  const util = league.roster_positions.filter((p) => p !== 'BN').indexOf('UTIL');
  const victim = leg.starters[util];
  // Stat points that score exactly `fpts` fantasy points under the league's scoring.
  const statPts = (fpts) => fpts / league.scoring_settings.pts;
  // A bench player with a game on the next day of games (what Optimize picks for),
  // after their first (finished) one, becomes a must-start.
  const { data } = await (await fetch('https://sleeper.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'query scores { scores(sport: "nba", season_type: "regular", season: "2026", week: 1) { game_id date start_time status metadata } }' }),
  })).json();
  fakeMidWeek(data.scores);
  const players = await (await fetch('https://api.sleeper.app/v1/players/nba')).json();
  const ahead = (team) => data.scores.filter((g) => [g.metadata?.home_team?.team, g.metadata?.away_team?.team].includes(team) &&
    !sleeper.finished.has(g.game_id) && g.status === 'pre_game' && g.start_time > Date.now() + 3600e3);
  const nextDay = myRoster.players.flatMap((id) => ahead(players[id]?.team).map((g) => g.date)).sort()[0];
  const placed = new Set([...leg.starters, ...(myRoster.taxi || []), ...(myRoster.reserve || [])]);
  const bench = myRoster.players.filter((id) => !placed.has(id) && ahead(players[id].team).some((g) => g.date === nextDay));
  assert.ok(bench.length, `a bench player plays on ${nextDay}`);
  const star = bench[0];
  // Another starter with a game left had a big finished game, worth locking over
  // the 10s they're projected after it. Every other starter's finished game
  // scored nothing, so there's nothing else to lock or lose.
  const existing = { ...leg.starters_games };
  const locker = leg.starters.find((id) => id !== victim && id !== '0' && !(id in existing) && ahead(players[id]?.team).length);
  assert.ok(locker, 'a starter with a game left');
  const starting = new Set(leg.starters);
  const quiet = (r) => (starting.has(r.player_id) && sleeper.finished.has(r.game_id) ? { ...r, stats: { pts: 0 } } : r);
  const big = (r) => ({ ...r, stats: { pts: statPts(sleeper.finished.has(r.game_id) ? 70 : 10) } });
  // The UTIL starter scored a little in their finished game and is projected nothing after it.
  sleeper.projections = (rows) => rows.map((r) => {
    if (r.player_id === star) return { ...r, stats: { pts: statPts(50) } };
    if (r.player_id === victim) return { ...r, stats: { pts: sleeper.finished.has(r.game_id) ? statPts(3) : 0 } };
    if (r.player_id === locker) return big(r);
    return quiet(r);
  });
  // The lineup was seen (by openMyTeam) before the finished games tip off now.
  sleeper.tipAt = Date.now();
  await page.reload();
  await page.locator(panel('.taxi-head .hint')).waitFor({ timeout: 30000 });

  // Offered on your own team only.
  await page.locator(panel('button.optimize')).waitFor();
  const other = sleeper.rosters.find((r) => r.roster_id !== myRoster.roster_id);
  await pickRoster(other.roster_id);
  await page.locator(panel('button.optimize')).waitFor({ state: 'detached' });
  await pickRoster(myRoster.roster_id);

  const before = sleeper.mutations.length;
  await page.locator(panel('button.optimize')).click();
  await page.locator(dialog('.os-row')).first().waitFor();
  assert.ok(await page.locator(dialog('.form-wait')).count() > 0, 'form waits for the logs');
  assert.match(await page.locator(dialog('.op-sum')).textContent(), /Week projection\s*Locked or final score per starter\s*\d+\.\d\d\s*→\s*\d+\.\d\d\s*\+\d+\.\d\d/);
  // The tooltip shows on hover, inside the dialog.
  assert.equal(await page.locator(dialog('.how-tip')).isVisible(), false);
  await page.locator(dialog('.how')).hover();
  assert.match(await page.locator(dialog('.how-tip')).innerText(), /^How it picks:\nStarts your best projected players/);
  await page.screenshot({ path: `${OUT}optimize-how.png` });
  // On a row that stays as it is the chart dims, the tooltip doesn't: it looks the same on every row.
  const sameCol = page.locator(dialog('.os-row.same .form-chart .fcol:has(.bar)')).first();
  await sameCol.hover();
  assert.ok(await sameCol.locator('.form-tip').evaluate((el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o === 1; }), 'tooltip is opaque on a dimmed row');
  await page.screenshot({ path: `${OUT}optimize-form-hover-same.png` });
  await page.mouse.move(0, 0);
  // The Proj value's tooltip names the player and game it's for, as opaque as the form's.
  const openCell = page.locator(dialog('.os-row.same .dp-open:has(.open-tip)')).first();
  await openCell.hover();
  const openTip = openCell.locator('.open-tip');
  assert.ok(await openTip.isVisible(), 'the Proj tooltip shows on hover');
  assert.match(await openTip.innerText(), /^.+, (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day (vs|at) [A-Z]{2,3}$/);
  assert.ok(await openTip.evaluate((el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o === 1; }), 'Proj tooltip is opaque on a dimmed row');
  await page.screenshot({ path: `${OUT}optimize-proj-hover.png` });
  await page.mouse.move(0, 0);
  // One row per starting slot, in lineup order, each showing who's there now.
  const slots = league.roster_positions.filter((p) => p !== 'BN');
  assert.deepEqual(await page.locator(dialog('.os-row .os-slot')).allTextContents(), slots);
  const nowIn = await page.locator(dialog('.os-row')).evaluateAll((rows) =>
    rows.map((r) => r.querySelector('.os-p:not(.in) [data-player]')?.dataset.player ?? '0'));
  assert.deepEqual(nowIn, leg.starters, 'the current lineup, slot by slot');
  // Slots that stay say so, with no button.
  const same = page.locator(dialog('.os-row.same'));
  assert.ok(await same.count() > 0, 'some slots stay');
  assert.equal(await same.locator('button.os-apply').count(), 0);
  assert.match(await same.first().locator('.os-status').textContent(), /^(No change|Locked|Playing|Empty)$/);
  // A small lockable score given up is a soft warning: yellow, and Apply still works.
  const victimRow = page.locator(dialog('.os-row.swap.warning')).filter({ hasText: players[victim].full_name });
  assert.match(await victimRow.locator('.sub.drops.warn').textContent(), /^Drops lock-in 3\.00 \w{3} (vs|@) \w+$/, 'what benching gives up');
  assert.equal(await victimRow.locator('.score-chip.tier-red').textContent(), '3.00', 'the score shows in its tier color');
  // Substitution marks, as soccer apps show them: green up coming in, red down going out.
  assert.equal(await victimRow.locator('.os-p.in .os-arrow.in').getAttribute('aria-label'), 'Coming in');
  assert.equal(await victimRow.locator('.os-p.out .os-arrow.out').getAttribute('aria-label'), 'Going out');
  // Two clear options: apply the change (the filled button), or keep them and lock their score (a link that names them).
  assert.equal(await victimRow.locator('button.os-apply').innerText(), 'APPLY CHANGE');
  assert.match(await victimRow.locator('[data-op-lock-out]').innerText(), /^Keep .+, lock 3\.00$/);
  assert.match(await victimRow.locator('[data-op-lock-out]').getAttribute('title'), /^Or keep .+ and lock 3\.00 \(\w{3} (vs|@) \w+\) instead\. Locking is final/);
  assert.match(await page.locator(dialog('.warn-banner')).textContent(), new RegExp(`${players[victim].full_name} 3\\.00.* finished games? you could still lock in`));
  assert.equal(await page.locator(dialog('.lose-banner')).count(), 0, 'no hard stop for a red score');
  assert.equal(await page.locator(dialog('[data-action="apply-lineup"]')).isDisabled(), false);
  // The must-start comes in, on the same row as whoever goes out of that slot.
  const starRow = page.locator(dialog('.os-row.swap')).filter({ has: page.locator(`.os-p.in [data-player="${star}"]`) });
  assert.equal(await starRow.count(), 1, 'the must-start comes in');
  assert.match(await starRow.locator('.os-p.out').innerText(), /^Empty$|\nTo (bench|\w+) · (no game|\w{3} \d+\.\d\d)/, 'whoever it replaces goes somewhere, or the slot was empty');
  assert.match(await starRow.locator('.os-p.in .sub').first().textContent(), /^From bench · /);
  // The big finished game is recommended for locking, with what keeping it open would bring.
  const lockRow = page.locator(dialog('.os-row.lock'));
  assert.equal(await lockRow.count(), 1, 'one game worth locking');
  assert.equal(await lockRow.locator('.os-p [data-player]').first().getAttribute('data-player'), locker);
  assert.match(await lockRow.innerText(), /\w{3} (vs|@) \w+ · proj \d+\.\d\d( \w{3})?( with \S+ [^\n]+)?\s+Lockable until \w{3} \d{1,2}:\d\d(am|pm)[\s\S]*LOCK \d+\.\d\d\s+Keep open instead/i);
  assert.ok(Number(await lockRow.locator('.sub .score-chip.tier-green').textContent()) >= 70, 'the score, in its tier color');
  // The live week's projections set the open value, so it's judged against the score, not a fixed number.
  const locked = Number(await lockRow.locator('.sub .score-chip.tier-green').textContent());
  assert.ok(Number((await lockRow.innerText()).match(/proj (\d+\.\d\d)/)[1]) < locked / 2, 'keeping it open is worth far less');
  assert.match(await lockRow.locator('[data-op-lock-row]').textContent(), /^Lock \d+\.\d\d$/);
  const applyButton = page.locator(dialog('[data-action="apply-lineup"]'));
  assert.equal(await applyButton.textContent(), 'Lock in 1 game and apply all');
  // The Form column waits for every starter's game log, then draws the charts together (the locked score's bar in gold).
  await page.locator(dialog('.form-chart')).first().waitFor({ timeout: 15000 });
  assert.equal(await page.locator(dialog('.form-wait')).count(), 0, 'form shows once all starters are in');
  assert.ok(await lockRow.locator('.form-chart .bar.lock').count() === 1, 'the lock score is marked in the chart');
  // Hovering a bar shows its scores at once: whole numbers, the lock score exact in gold, no words.
  const lockCol = lockRow.locator('.form-chart .fcol:has(.bar.lock)');
  await lockCol.hover();
  const tip = lockCol.locator('.form-tip');
  assert.ok(await tip.isVisible(), 'the tooltip shows on hover');
  assert.match(await lockCol.locator('.form-tip .lk').textContent(), /^\d+\.\d\d$/);
  assert.doesNotMatch(await tip.innerText(), /Lock|projection/i);
  assert.doesNotMatch((await tip.innerText()).replace(/\d+\.\d\d/, ''), /\./, 'the other scores are whole');
  await page.screenshot({ path: `${OUT}optimize-form-hover.png` });
  await page.mouse.move(0, 0);
  // Every slot fits on screen, with no scrolling.
  assert.ok(await page.locator(dialog('.dialog-body')).evaluate((el) => el.scrollHeight <= el.clientHeight), 'no scroll');
  await page.screenshot({ path: `${OUT}optimize-dialog.png` });
  // Kept open, it stays listed and the plan goes on without it.
  await lockRow.locator('[data-op-keep]').click();
  await page.locator(dialog('.os-row.lock.off')).waitFor();
  assert.match(await page.locator(dialog('.os-row.lock')).innerText(), /Keeping open[\s\S]*Open\s+Lock instead/i);
  assert.equal(await applyButton.textContent(), 'Apply all');
  await page.locator(dialog('[data-op-relock]')).click();
  await page.locator(dialog('.os-row.lock:not(.off)')).waitFor();

  // A player's card opens over the dialog; closing it comes back to the dialog.
  await page.locator(dialog(`.os-p button.name[data-player="${star}"]`)).click();
  await page.locator(dialog('h2.pc-name')).filter({ hasText: players[star].full_name }).waitFor({ timeout: 30000 });
  assert.equal(await page.locator(dialog('.os-row')).first().isVisible(), true, 'the dialog stays underneath');
  await page.screenshot({ path: `${OUT}optimize-card.png` });
  await page.keyboard.press('Escape');
  await page.locator(dialog('.pc')).waitFor({ state: 'detached' });
  await page.locator(dialog('.os-row')).first().waitFor();

  // Dismissing changes nothing.
  await page.locator(dialog('.op-foot button[data-action="close-modal"]')).click();
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  assert.equal(sleeper.mutations.length, before, 'nothing saved on cancel');

  // One row applies on its own; the dialog stays open on what's left.
  const lineupBefore = [...leg.starters];
  await page.locator(panel('button.optimize')).click();
  await starRow.locator('button.os-apply').click();
  await starRow.waitFor({ state: 'detached' });
  assert.equal(sleeper.mutations.length, before + 1, 'one save');
  assert.match(sleeper.mutations.at(-1).query, /mutation update_matchup_leg/);
  assert.equal(sleeper.mutations.at(-1).variables.starters_games, undefined, 'no lock with it');
  const rowSaved = JSON.parse(sleeper.mutations.at(-1).query.match(/starters: (\[[^\]]*\])/)[1]);
  const moved = rowSaved.map((id, i) => i).filter((i) => rowSaved[i] !== lineupBefore[i]);
  assert.ok(moved.length >= 1 && rowSaved.includes(star), `the star comes in (slots ${moved})`);
  assert.equal(await page.locator(dialog('.os-row.same')).filter({ has: page.locator(`[data-player="${star}"]`) }).count(), 1, 'their slot now stays');
  assert.equal(await page.locator(dialog('.os-row.lock')).count(), 1, 'the lock is still offered');
  assert.match(await page.locator(dialog('.op-done')).textContent(), /^Saved: .*to (bench|\w+)/, 'says what saved, in the dialog');
  await page.screenshot({ path: `${OUT}optimize-row-applied.png` });
  // A lock applies on its own too, keeping the lineup as it stands.
  await page.locator(dialog('[data-op-lock-row]')).click();
  await page.locator(dialog('.os-row.lock')).waitFor({ state: 'detached' });
  const lockSave = sleeper.mutations.at(-1);
  assert.match(lockSave.query, /mutation update_matchup_leg/);
  assert.deepEqual(Object.keys(JSON.parse(lockSave.variables.starters_games)).filter((id) => !(id in existing)), [locker]);
  assert.deepEqual(JSON.parse(lockSave.query.match(/starters: (\[[^\]]*\])/)[1]), rowSaved, 'the lineup as it stands');
  assert.match(await page.locator(dialog('.op-done')).textContent(), /^Locked .+ \d+\.\d\d$/);
  assert.match(await page.locator(dialog('.os-row.same.locked')).filter({ has: page.locator(`[data-player="${locker}"]`) }).textContent(), /Locked\s*$/);
  await page.keyboard.press('Escape');
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  // Back to the starting lineup for the rest of the test.
  leg.starters = lineupBefore;
  leg.starters_games = { ...existing };
  // Sleeper's rule: benched since the game began (the row applied above did) makes it ineligible, even back in the lineup.
  await page.reload();
  await page.locator(panel('button.optimize')).click();
  const victimNow = page.locator(dialog('.os-row.swap')).filter({ has: page.locator(`.os-p.out [data-player="${victim}"]`) });
  await victimNow.waitFor();
  if (!rowSaved.includes(victim)) {
    assert.equal(await victimNow.locator('[data-op-lock-out]').count(), 0, 'nothing to lock: benched since tip-off');
    assert.equal(await victimNow.locator('.sub.drops').count(), 0);
  }
  await page.keyboard.press('Escape');
  // A fresh game for them, started and never benched: Lock keeps them and locks it, nothing else moves.
  sleeper.tipAt = Date.now();
  await page.reload();
  await page.locator(panel('button.optimize')).click();
  await victimNow.locator('[data-op-lock-out]').click();
  await victimNow.waitFor({ state: 'detached' });
  const lockOut = sleeper.mutations.at(-1);
  assert.deepEqual(Object.keys(JSON.parse(lockOut.variables.starters_games)).filter((id) => !(id in existing)), [victim], 'just that lock');
  assert.deepEqual(JSON.parse(lockOut.query.match(/starters: (\[[^\]]*\])/)[1]), lineupBefore, 'the lineup as it stands');
  assert.match(await page.locator(dialog('.op-done')).textContent(), /^Locked .+ 3\.00$/);
  assert.equal(await page.locator(dialog('.os-row.same.locked')).filter({ has: page.locator(`[data-player="${victim}"]`) }).count(), 1, 'now locked in its slot');
  await page.keyboard.press('Escape');
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  leg.starters_games = { ...existing };
  const beforeGreen = sleeper.mutations.length;

  // Now the UTIL starter's finished game was green (45, over the league's green line, which moves with its games) and every bench player is a must-start,
  // the star most of all, so ties among the bench can't leave them out.
  sleeper.projections = (rows) => rows.map((r) => {
    if (r.player_id === star) return { ...r, stats: { pts: statPts(60) } };
    if (bench.includes(r.player_id)) return { ...r, stats: { pts: sleeper.finished.has(r.game_id) ? 0 : statPts(50) } };
    if (r.player_id === victim) return { ...r, stats: { pts: sleeper.finished.has(r.game_id) ? statPts(45) : 0 } };
    if (r.player_id === locker) return big(r);
    return quiet(r);
  });
  await page.reload();
  await page.locator(panel('button.optimize')).click();
  await page.locator(dialog('.lose-banner')).waitFor();
  assert.match(await page.locator(dialog('.lose-banner')).textContent(), new RegExp(players[victim].full_name));
  // Big games earn scoring bonuses too, so the score is at least what was set.
  const given = Number((await page.locator(dialog('.os-row.losing')).filter({ hasText: players[victim].full_name }).textContent()).match(/Drops lock-in (\d+\.\d\d)/)[1]);
  assert.ok(given >= 24, `a green score (${given})`);
  const apply = page.locator(dialog('[data-action="apply-lineup"]'));
  assert.match(await apply.textContent(), /^Lock in 1 game and apply all, losing \d+\.\d\d pts$/);
  assert.equal(await apply.isDisabled(), true, 'giving up a green score needs the tick box');
  await page.screenshot({ path: `${OUT}optimize-green.png` });
  await page.locator(dialog('[data-op-ack]')).check();
  await apply.click();
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  await page.locator(panel('.notice.ok')).waitFor();
  const saved = sleeper.mutations.slice(beforeGreen);
  assert.equal(saved.length, 1, 'the lineup and the lock in one save');
  assert.match(saved[0].query, /mutation update_matchup_leg/);
  const locks = JSON.parse(saved[0].variables.starters_games);
  assert.deepEqual(Object.keys(locks).filter((id) => !(id in existing)), [locker], 'one new lock');
  for (const [id, game] of Object.entries(existing)) assert.equal(String(locks[id]), String(game), 'existing locks are left alone');
  assert.ok(sleeper.finished.has(locks[locker]), 'locks the finished game');
  const starters = JSON.parse(saved[0].query.match(/starters: (\[[^\]]*\])/)[1]);
  assert.ok(starters.includes(star) && !starters.includes(victim) && starters.includes(locker));
  assert.equal(starters.indexOf(locker), leg.starters.indexOf(locker), 'the locked player keeps their slot');
  assert.match(await shadowText('.notice.ok'), /^Locked .+ \d+\.\d\d · Saved: (\d+ lineup changes|.*to bench)$/);
  await page.screenshot({ path: `${OUT}optimize-saved.png` });

  // Applied again, the lineup is already the best one.
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });
  await page.locator(panel('button.optimize')).click();
  assert.match(await page.locator(dialog('.dialog-body')).textContent(), /already your best lineup/);
  await page.keyboard.press('Escape');
  sleeper.projections = null;
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('logged in: a move that takes a score out of the lineup asks first; Keep leaves it alone, Yes saves it', async () => {
  documentBody = LOGGED_IN;
  sleeper.rosters = null;
  await startMidWeek();
  const myRoster = await openMyTeam(TEAM_URL);
  const leg = sleeper.legs[1].find((l) => l.roster_id === myRoster.roster_id);
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  const util = league.roster_positions.filter((p) => p !== 'BN').indexOf('UTIL');
  const lineupBefore = [...leg.starters];
  const starter = leg.starters[util];
  assert.notEqual(starter, '0', 'a UTIL starter');
  // Every finished game scored 20, and the lineup was seen (by openMyTeam) before
  // they tip off now, so each starter's finished game can still be locked in.
  const statPts = (fpts) => fpts / league.scoring_settings.pts;
  sleeper.projections = (rows) => rows.map((r) => (sleeper.finished.has(r.game_id) ? { ...r, stats: { pts: statPts(20) } } : r));
  sleeper.tipAt = Date.now();
  await page.reload();
  await page.locator(panel('.taxi-head .hint')).waitFor({ timeout: 30000 });
  const players = await (await fetch('https://api.sleeper.app/v1/players/nba')).json();
  const before = sleeper.mutations.length;

  // The UTIL starter's slot, then the first bench player offered for it: the dialog, not a save.
  const pick = async () => {
    await page.locator(panel(`button.slot[data-spot="s:${util}"]`)).click();
    await page.locator(panel('.card.selected')).waitFor();
    const bench = page.locator(panel('.card.target button.slot.bn')).first();
    const id = (await bench.getAttribute('data-spot')).slice(2);
    await bench.click();
    await page.locator(dialog('.swap-ask')).waitFor();
    return id;
  };
  await pick();
  assert.equal(await page.locator(dialog('#dialog-title')).textContent(), 'Take a score out of your lineup?');
  const ask = await page.locator(dialog('.swap-ask')).textContent();
  assert.match(ask, new RegExp(`${players[starter].full_name}'s 20\\.00 \\(\\w{3} (vs|@) \\w+\\) can still be locked in; on the bench it can't\\.`));
  assert.match(ask, /Move: .+ to bench, .+ to UTIL/);
  await page.screenshot({ path: `${OUT}swap-confirm.png` });
  // Keep: nothing saves, and the pick is dropped too.
  await page.locator(dialog('button[data-action="close-modal"]:not(.close)')).click();
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  assert.equal(sleeper.mutations.length, before, 'nothing saved');
  assert.equal(await page.locator(panel('.card.selected')).count(), 0, 'the pick is dropped');
  // Yes: the move saves as any swap does.
  const benchId = await pick();
  await page.locator(dialog('[data-action="swap-confirm"]')).click();
  await page.locator(dialog('.modal')).waitFor({ state: 'detached' });
  await page.locator(panel('.notice.ok')).waitFor();
  assert.equal(sleeper.mutations.length, before + 1, 'one save');
  const saved = JSON.parse(sleeper.mutations.at(-1).query.match(/starters: (\[[^\]]*\])/)[1]);
  assert.equal(saved[util], benchId, 'the bench player took the slot');
  assert.ok(!saved.includes(starter), 'the starter is out');
  assert.match(await shadowText('.notice.ok'), /^Saved: .+ to bench, .+ to UTIL$/);
  await page.locator(panel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });
  leg.starters = lineupBefore;
  sleeper.projections = null;
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('logged in with a session Sleeper turns down: asks to log back in instead of showing wrong numbers', async () => {
  documentBody = LOGGED_IN;
  sleeper.rejectSession = true;
  await page.goto(MATCHUP_URL);
  await page.locator(panel('.session-expired')).waitFor({ timeout: 30000 });
  assert.match(await page.locator(panel('.session-expired')).innerText(), /Log back in to Sleeper[\s\S]*Log out of Sleeper, log back in, then reload this page\./);
  assert.equal(await page.locator(panel('.mu-head, .card, .team-card')).count(), 0, 'no numbers from the logged-out fallbacks');
  await page.screenshot({ path: `${OUT}session-expired.png` });
  // The API log shows what failed.
  await page.locator(panel('[data-tab="api"]')).click();
  await page.locator(panel('.status.bad'), { hasText: '401' }).first().waitFor();
  await page.locator(panel('[data-tab="page"]')).click();

  // Logging back in gives the page a new token; a refresh then loads normally.
  sleeper.rejectSession = false;
  await page.evaluate((t) => localStorage.setItem('token', `${t}-fresh`), FAKE_TOKEN);
  await page.locator(panel('[data-action="refresh"]')).click();
  await page.locator(panel('.mu-head')).waitFor({ timeout: 30000 });
  assert.equal(await page.locator(panel('.session-expired')).count(), 0);
  documentBody = LOGGED_OUT;
});

const corner = (sel = '') => `#sleeper-nba-scoring ${sel}`;

test('what-if scoring: try other values from the corner on the Team, Matchup and player card, then switch back', async () => {
  documentBody = LOGGED_IN;
  sleeper.rosters = null;
  await startMidWeek();
  // Hidden by default: admin tools only show once a URL turns them on.
  await openMyTeam(TEAM_URL);
  await page.waitForTimeout(500);
  assert.equal(await page.locator(corner('.wi-dock')).count(), 0, 'no Scoring control without ?snp-admin=1');
  await openMyTeam(`${TEAM_URL}?snp-admin=1`);
  // Sleeper's router drops the query string as you move around; the choice sticks anyway.
  await page.evaluate(() => history.replaceState({}, '', location.pathname));
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  const pts = league.scoring_settings.pts;
  const cells = () => page.locator(panel('.card .cell .v')).allTextContents();
  const before = await cells();
  const leagueProj = await page.locator(panel('.team-card .score .sub')).textContent();
  assert.match(leagueProj, /^proj \d+\.\d\d$/);

  // Collapsed: League is on, and What-if waits for a change.
  await page.locator(corner('.wi-dock')).waitFor();
  assert.equal(await page.locator(corner('[data-wi="league"]')).getAttribute('aria-checked'), 'true');
  assert.equal(await page.locator(corner('[data-wi="whatif"]')).isDisabled(), true);

  // Typing applies as you go and keeps the field focused.
  await page.locator(corner('[data-wi="toggle-open"]')).click();
  const input = page.locator(corner('input[data-wi-key="pts"]'));
  assert.equal(await input.inputValue(), String(pts));
  await input.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(String(pts * 3), { delay: 30 });
  assert.equal(await input.evaluate((el) => el.getRootNode().activeElement === el), true, 'still typing in the same field');
  assert.equal(await input.inputValue(), String(pts * 3));
  await page.locator(corner('.wi-row.changed .wi-was')).filter({ hasText: `League ${pts}` }).waitFor();
  await page.locator(panel('.app.whatif')).waitFor();
  assert.match(await page.locator(panel('.whatif-banner')).textContent(), new RegExp(`Points Scored ${pts} → ${pts * 3}`));
  assert.notDeepEqual(await cells(), before, 'projections rescored');
  assert.notEqual(await page.locator(panel('.team-card .score .sub')).textContent(), leagueProj, 'the projection rescored too');
  assert.equal(await page.locator(panel('button.optimize')).isDisabled(), true, 'Optimize uses league scoring');
  await page.screenshot({ path: `${OUT}whatif-editor.png` });

  // Like a tooltip, a click elsewhere closes the editor; the switch stays on What-if.
  await page.locator(panel('.team-card')).click({ position: { x: 5, y: 5 } });
  await page.locator(corner('.wi-pop')).waitFor({ state: 'detached' });
  assert.equal(await page.locator(corner('[data-wi="whatif"]')).getAttribute('aria-checked'), 'true');
  assert.equal(await page.locator(corner('[data-wi="whatif"] .count')).textContent(), '1');
  await page.screenshot({ path: `${OUT}whatif-on.png` });

  // The player card is rescored too, with the switch still reachable over it.
  await page.locator(panel('.card button.name')).first().click();
  await page.locator(dialog('.pc.whatif .whatif-banner')).waitFor({ timeout: 30000 });
  await page.locator(dialog('.pc-table.log tbody tr:not(.skeleton)')).first().waitFor({ timeout: 30000 });
  // Its game log shows the league's Fpts and the what-if adminFPTS side by side.
  assert.deepEqual(await page.locator(dialog('.pc-table.log thead tr:not(.group) th')).allTextContents(),
    ['Wk', 'Date', 'Opp', 'Proj', 'Fpts', 'adminFPTS', 'Min', 'Pts', 'Reb', 'Ast', 'Stl', 'Blk', 'To', 'Fg', '3pt', 'Ft']);
  const played = page.locator(dialog('.pc-table.log tbody tr')).filter({ has: page.locator('td.fpts.admin:not(:text("-"))') }).first();
  if (await played.count()) {
    const [fpts, adminFpts] = (await played.locator('td.fpts').allTextContents()).map(Number);
    assert.ok(adminFpts > fpts, `adminFPTS (${adminFpts}) beats Fpts (${fpts}) with points worth more`);
  }
  const box = await page.locator(corner('.wi-dock')).boundingBox();
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [box.x + box.width / 2, box.y + box.height / 2]), 'sleeper-nba-scoring');
  await page.screenshot({ path: `${OUT}whatif-card.png` });
  await page.keyboard.press('Escape');
  await page.locator(dialog('.pc')).waitFor({ state: 'detached' });

  // Remembered across reloads and pages (no ?snp-admin here); the Matchup tab sets aside Sleeper's totals and Lock-In.
  await page.goto(MATCHUP_URL);
  await page.locator(panel('.app.whatif .mu-head')).waitFor({ timeout: 30000 });
  const whatIfHead = await page.locator(panel('.mu-head')).textContent();
  assert.equal(await page.locator(panel('[data-lock]')).count(), 0, 'no locking real points from what-if numbers');
  await page.screenshot({ path: `${OUT}whatif-matchup.png` });

  // Back to the league's scoring from the switch, and back again.
  await page.locator(corner('[data-wi="league"]')).click();
  await page.locator(panel('.app.whatif')).waitFor({ state: 'detached' });
  assert.notEqual(await page.locator(panel('.mu-head')).textContent(), whatIfHead, 'the league\'s numbers again');
  await page.locator(corner('[data-wi="whatif"]')).click();
  await page.locator(panel('.app.whatif')).waitFor();

  // Reset puts every value back and turns what-if off.
  await page.locator(corner('[data-wi="toggle-open"]')).click();
  await page.locator(corner('[data-wi="reset"]')).click();
  await page.locator(panel('.app.whatif')).waitFor({ state: 'detached' });
  assert.equal(await page.locator(corner('input[data-wi-key="pts"]')).inputValue(), String(pts));
  assert.equal(await page.locator(corner('.wi-row.changed')).count(), 0);
  await page.keyboard.press('Escape');
  await page.locator(corner('.wi-pop')).waitFor({ state: 'detached' });
  assert.equal(await page.locator(corner('[data-wi="whatif"]')).isDisabled(), true);
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('what-if scoring: the Players tab gets sortable adminFPTS and adminDelta columns beside FPTS', async () => {
  documentBody = playersTable([
    { id: 'scorer', pos: 'PG', owner: 'OuiThePeople the longest name', stats: { fpts_proj: 32, pts: 30, reb: 2, gp: 1 } },
    { id: 'guard', pos: 'PG', stats: { fpts_proj: 31, pts: 29, reb: 2, gp: 1 } },
    { id: 'rebounder', pos: 'C', stats: { fpts_proj: 30, pts: 10, reb: 20, gp: 1 } },
    // Two games: Sleeper stores totals and shows them per game (31.0), but sorts on the totals.
    { id: 'veteran', pos: 'SF', stats: { fpts_proj: 62, pts: 60, reb: 2, gp: 2 } },
  ]);
  await page.goto(`${PLAYERS_URL}?snp-admin=1`);
  const labels = () => page.locator('.stat-key-header .label').allTextContents();
  const order = () => page.locator('.player-list-item').evaluateAll((rows) => rows.map((r) => r.dataset.id));
  // FPTS, admin FPTS, admin Delta, then PTS and REB.
  const cells = (id) => page.locator(`.player-list-item[data-id="${id}"] .cell`).evaluateAll((els) => els.map((el) => el.querySelector('.snp-delta, .snp-value')?.textContent ?? el.textContent))
    .then((all) => [...all.slice(0, 3), all[4], all[6]]);
  const badge = (id) => page.locator(`.player-list-item[data-id="${id}"] .snp-delta`);
  const shown = async (id, text) => page.waitForFunction(([i, t]) => document.querySelector(`.player-list-item[data-id="${i}"] .snp-delta`)?.textContent === t, [id, text]);
  await page.waitForFunction(() => [...document.querySelectorAll('.stat-key-header .label')].some((l) => l.textContent === 'admin Delta'), null, { timeout: 30000 });
  assert.deepEqual(await labels(), ['FPTS', 'admin FPTS', 'admin Delta', 'MIN', 'PTS', '3PM', 'REB', 'AST', 'STL', 'BLK', 'TO'], 'right after FPTS');
  await shown('rebounder', '0');
  assert.deepEqual(await cells('rebounder'), ['30.0', '30.0', '0', '10.0', '20.0'], 'matches FPTS until a value changes, so nobody moves');
  assert.deepEqual(await cells('veteran'), ['31.0', '31.0', '0', '30.0', '1.0'], 'per game, like every column');
  assert.equal(await page.locator('.stat-key-header .label span').nth(1).evaluate((el) => getComputedStyle(el).textTransform), 'none', 'reads as named');
  // Every row, owner line or not, puts each value where Sleeper's table does
  // (centered under its left-aligned header, 17px left of the header's box),
  // and all 11 columns fit in Sleeper's 796px row.
  const layout = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.stat-key-header .label')].map((l) => l.getBoundingClientRect());
    return [...document.querySelectorAll('.player-list-item')].map((row) => {
      const cellBoxes = [...row.querySelectorAll('.cell')].map((c) => c.getBoundingClientRect());
      return { offsets: [...new Set(labels.map((l, i) => Math.round(cellBoxes[i].x - l.x)))], overflow: Math.round(cellBoxes.at(-1).right - row.getBoundingClientRect().right) };
    });
  });
  for (const row of layout) {
    assert.deepEqual(row.offsets, [0], 'each value right under its label');
    assert.ok(row.overflow <= 0, `the last column fits (${row.overflow}px over)`);
  }

  // The Scoring control is here too; changing a value rescores and reranks.
  await page.locator(corner('[data-wi="toggle-open"]')).click();
  const reb = page.locator(corner('input[data-wi-key="reb"]'));
  await reb.fill(String((await reb.inputValue()) * 1 + 2));
  await shown('rebounder', '+3');
  assert.deepEqual(await cells('rebounder'), ['30.0', '70.0', '+3', '10.0', '20.0']);
  assert.deepEqual(await cells('scorer'), ['32.0', '36.0', '−1', '30.0', '2.0']);
  assert.deepEqual(await cells('veteran'), ['31.0', '33.0', '−2', '30.0', '1.0'], 'ranked per game, not on its two-game total');
  // Both places show under the badge, to check a shift at a glance.
  assert.equal(await page.locator('.player-list-item[data-id="rebounder"] .snp-places').textContent(), '#4→#1');
  assert.equal(await page.locator('.player-list-item[data-id="veteran"] .snp-places').textContent(), '#2→#4');
  assert.equal(await page.locator('.player-list-item[data-id="scorer"] .snp-places').textContent(), '#1→#2');
  assert.match(await page.locator('.player-list-item[data-id="scorer"] [data-snp-delta]').getAttribute('title'), /Rank by FPTS 1, by adminFPTS 2/);
  const color = await page.locator('.player-list-item[data-id="rebounder"] .cell').nth(1).evaluate((el) => getComputedStyle(el).color);
  assert.equal(color, 'rgb(182, 156, 255)', 'adminFPTS in the what-if color once a value changes');
  // Green up, red down, deeper for the bigger move.
  assert.equal(await badge('rebounder').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(52, 168, 83, 0.9)');
  assert.equal(await badge('scorer').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(214, 69, 80, 0.43)');
  await page.keyboard.press('Escape');

  // All three columns sort from their headers, with a thin bar under the sorted one.
  const sortedLabel = () => page.locator('.stat-key-header .label').evaluateAll((els) => els.filter((el) => el.hasAttribute('data-snp-sorted')).map((el) => el.textContent));
  assert.deepEqual(await order(), ['veteran', 'scorer', 'guard', 'rebounder'], "sorted by FPTS (Sleeper's own column sorts on totals)");
  assert.deepEqual(await sortedLabel(), ['FPTS']);
  assert.equal(await page.locator('.stat-key-header .label[data-snp-sorted]').evaluate((el) => getComputedStyle(el, '::after').backgroundColor), 'rgb(0, 206, 184)');
  await page.locator('.stat-key-header .label', { hasText: 'admin FPTS' }).click();
  assert.deepEqual(await order(), ['rebounder', 'scorer', 'guard', 'veteran'], 'sorted by adminFPTS per game, as shown');
  await page.waitForFunction(() => document.querySelector('.stat-key-header .label[data-snp-sorted]')?.textContent === 'admin FPTS');
  await page.locator('.stat-key-header .label', { hasText: 'admin Delta' }).click();
  assert.deepEqual(await order(), ['rebounder', 'scorer', 'guard', 'veteran'], 'sorted by adminDelta, biggest riser first');
  await shown('rebounder', '+3');
  await page.waitForFunction(() => document.querySelector('.stat-key-header .label[data-snp-sorted]')?.textContent === 'admin Delta');
  await page.screenshot({ path: `${OUT}whatif-players.png` });
  await page.locator('.stat-key-header .label', { hasText: /^FPTS$/ }).click();
  assert.deepEqual(await order(), ['veteran', 'scorer', 'guard', 'rebounder']);

  // Ranks are within the list on screen: among guards only, nobody moves.
  await page.locator('.filters [data-pos="PG"]').click();
  await shown('scorer', '0');
  assert.equal(await badge('guard').textContent(), '0');
  await page.locator('.filters [data-pos="ALL"]').click();
  await shown('scorer', '−1');

  // Reset brings adminFPTS back to FPTS.
  await page.locator(corner('[data-wi="toggle-open"]')).click();
  await page.locator(corner('[data-wi="reset"]')).click();
  await shown('rebounder', '0');
  assert.deepEqual(await cells('rebounder'), ['30.0', '30.0', '0', '10.0', '20.0']);
  await page.keyboard.press('Escape');

  // ?snp-admin=0 (here pushed the way Sleeper's router moves) takes the columns and the control away, and it sticks.
  await page.evaluate(() => history.pushState({}, '', `${location.pathname}?snp-admin=0`));
  await page.waitForFunction(() => document.querySelectorAll('.stat-key-header .label').length === 9);
  assert.deepEqual(await labels(), ['FPTS', 'MIN', 'PTS', '3PM', 'REB', 'AST', 'STL', 'BLK', 'TO']);
  await page.locator(corner('.wi-dock')).waitFor({ state: 'detached' });
  await page.goto(PLAYERS_URL);
  await page.waitForTimeout(1500);
  assert.equal((await labels()).length, 9, 'still off after a reload');
  assert.equal(await page.locator(corner('.wi-dock')).count(), 0);
  documentBody = LOGGED_OUT;
});

const nflDialog = (sel = '') => `#sleeper-nfl-dialog ${sel}`;
// The Players tab remembers your view per league in the page's storage; each test starts without one.
async function forgetPlayersView() {
  await page.goto(PLAYERS_URL);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('snp:players-view:')).forEach((k) => localStorage.removeItem(k)));
}

test('players tab opens on Projection for the current week, then on whatever you had on last', async () => {
  const STAT_KEYS = ['fpts', 'sp', 'pts', 'tpm', 'reb', 'ast', 'stl', 'blk', 'to'];
  const players = [{ id: 'guard', pos: 'PG', team: 'LAL', stats: { fpts: 10, fpts_proj: 12, pts: 10 } }];
  const dropdown = page.locator('.app-dropdown .selected');
  documentBody = playersTable(players, { statType: 'stat', statInterval: 'season', statKeys: STAT_KEYS, sort: 'fpts' }, { leg: 2 });
  await forgetPlayersView();
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statType === 'proj' && panel.state.statInterval === 2, null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => panel.fetched), [['proj', 2]], 'loaded the way Sleeper\'s own dropdown loads a week');
  await page.waitForFunction(() => document.querySelector('.app-dropdown .selected').textContent === 'Week 2 (Current)');
  // The current week is listed twice: first, and in its place, both marked.
  assert.deepEqual(await page.locator('.app-dropdown .option').allTextContents().then((names) => names.slice(0, 5)),
    ['Week 2 (Current)', 'Season', 'Week 1', 'Week 2 (Current)', 'Week 3']);
  // What the user picks next sticks.
  await page.evaluate(() => panel.setState({ statType: 'stat', statInterval: 'season' }));
  await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(() => [panel.state.statType, panel.state.statInterval, panel.fetched.length]), ['stat', 'season', 1]);
  assert.equal(await dropdown.textContent(), 'Season');
  // And comes back next time: Stats for the season.
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statType === 'stat' && panel.state.statInterval === 'season', null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => panel.fetched), [], 'already what Sleeper opened on');
  // Stats for this week, on Worst with Shooting: all of it comes back.
  await page.waitForFunction(() => panel.snpOpenedFor);
  await page.evaluate(() => panel.setState({ statInterval: 2, leg: 2 }));
  await page.locator('.snp-week-pick button', { hasText: 'Worst' }).click();
  await page.locator('.snp-shot-toggle').click();
  await page.waitForFunction(() => panel.state.statKeys.includes('fta'));
  // From the first frame: the table is never seen until it's the view you had, with our columns in.
  await page.addInitScript(() => {
    if (!localStorage.getItem('snp-test-frames')) return;
    window.__frames = [];
    const sample = () => {
      const el = document.querySelector('.integration-players-panel');
      // The stand-in's panel is a top-level const: reachable by name, not on window.
      // eslint-disable-next-line no-undef
      if (el && typeof panel !== 'undefined') {
        window.__frames.push({ visible: getComputedStyle(el).visibility === 'visible', type: panel.state.statType, interval: panel.state.statInterval, keys: panel.state.statKeys.join() });
      }
      if (window.__frames.length < 600) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.evaluate(() => localStorage.setItem('snp-test-frames', '1'));
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statType === 'stat' && panel.state.statInterval === 2, null, { timeout: 30000 });
  await page.locator('.snp-week-pick [aria-checked="true"]', { hasText: 'Worst' }).waitFor();
  await page.waitForFunction(() => window.__frames.some((f) => f.visible));
  const frames = await page.evaluate(() => { localStorage.removeItem('snp-test-frames'); return window.__frames; });
  const early = frames.filter((f) => f.visible && !(f.type === 'stat' && f.interval === 2 && f.keys.includes('Week') && f.keys.includes('fta')));
  assert.deepEqual(early, [], 'shown only once settled');
  assert.ok(frames.some((f) => !f.visible), 'hidden while it settled');
  await page.waitForFunction(() => panel.state.statKeys.includes('fta'));
  assert.equal(await page.locator('.snp-shot-toggle').getAttribute('aria-pressed'), 'true');
  // That was the current week, so when the next one starts, it opens on that one.
  documentBody = playersTable(players, { statType: 'stat', statInterval: 'season', statKeys: STAT_KEYS, sort: 'fpts' }, { leg: 3 });
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statType === 'stat' && panel.state.statInterval === 3, null, { timeout: 30000 });
  // A past week stays that week.
  await page.waitForFunction(() => panel.snpOpenedFor);
  await page.evaluate(() => panel.setState({ statType: 'proj', statInterval: 1, leg: 1 }));
  await page.waitForTimeout(700);
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statType === 'proj' && panel.state.statInterval === 1, null, { timeout: 30000 });

  // Already on this week: nothing to load, but Sleeper's dropdown reads "2026" until fixed.
  documentBody = playersTable(players, { statInterval: 1 }, { leg: 1 });
  await forgetPlayersView();
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => document.querySelector('.app-dropdown .selected').textContent === 'Week 1 (Current)', null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => panel.fetched), []);
  await forgetPlayersView();
  documentBody = LOGGED_OUT;
});
test('players tab in Stats: games played, games left, shooting at the end, and a week\'s best or worst game', async () => {
  // Each team's first game is final; the shooter's big game and the steady one are those.
  await startMidWeek();
  const { data } = await (await fetch('https://sleeper.com/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'query scores { scores(sport: "nba", season_type: "regular", season: "2026", week: 1) { game_id date status start_time metadata } }' }),
  })).json();
  fakeMidWeek(data.scores);
  const plays = (team) => (g) => [g.metadata?.home_team?.team, g.metadata?.away_team?.team].includes(team);
  const first = (team) => data.scores.find((g) => plays(team)(g) && sleeper.finished.has(g.game_id)).game_id;
  sleeper.weekStats = [
    { player_id: 'shooter', game_id: first('LAL'), stats: { sp: 2000, pts: 30, fgm: 12, fga: 20, tpa: 6, ftm: 4, fta: 5 } },
    { player_id: 'shooter', game_id: 'g2', stats: { sp: 1500, pts: 6, fgm: 3, fga: 14, tpa: 2 } },
    // A game sat out comes back with no stats, and is nobody's worst (and not a game played).
    { player_id: 'shooter', game_id: 'g3', stats: {} },
    { player_id: 'steady', game_id: first('BOS'), stats: { sp: 1800, pts: 20, fgm: 8, fga: 15, tpa: 1, ftm: 4, fta: 4 } },
  ];
  const STAT_KEYS = ['fpts', 'sp', 'pts', 'tpm', 'reb', 'ast', 'stl', 'blk', 'to'];
  documentBody = playersTable([
    // Sleeper's week stats are per game already, with no games-played count.
    // Projected the other way round from how they scored.
    { id: 'shooter', pos: 'SG', team: 'LAL', stats: { fpts: 18, fpts_proj: 30, sp: 1750, pts: 18, fgm: 7.5, fga: 17, tpa: 4, ftm: 2, fta: 2.5 } },
    { id: 'steady', pos: 'C', team: 'BOS', stats: { fpts: 20, fpts_proj: 10, sp: 1800, pts: 20, fgm: 8, fga: 15, tpa: 1, ftm: 4, fta: 4 } },
  ], { statType: 'stat', statInterval: 1, statKeys: STAT_KEYS, sort: 'fpts_proj' });
  await forgetPlayersView();
  await page.goto(PLAYERS_URL);
  const labels = () => page.locator('.stat-key-header .label').allTextContents();
  // A cell as it reads: our number when one is drawn over Sleeper's.
  await page.evaluate(() => {
    window.readCell = (id, key) => {
      const el = document.querySelectorAll(`.player-list-item[data-id="${id}"] .cell`)[panel.state.statKeys.indexOf(key)];
      return el && (el.querySelector('.snp-value')?.textContent ?? el.textContent);
    };
  });
  const cell = (id, key) => page.evaluate(([i, k]) => readCell(i, k), [id, key]);
  const cellIs = (id, key, text) => page.waitForFunction(([i, k, t]) => readCell(i, k) === t, [id, key, text]);
  await page.waitForFunction(() => panel.state.statKeys.includes('GP') && panel.state.statKeys.includes('Week'), null, { timeout: 30000 });
  assert.deepEqual(await labels(), ['FPTS', 'GP', 'Week', 'MIN', 'PTS', '3PM', 'REB', 'AST', 'STL', 'BLK', 'TO'], 'shooting stays out until asked for');
  // The week at a glance: a mark a day, played, on now, still to play, from each team's schedule.
  const strip = (id) => page.evaluate((i) => {
    const el = document.querySelectorAll(`.player-list-item[data-id="${i}"] .cell`)[panel.state.statKeys.indexOf('Week')]?.querySelector('.snp-week');
    return el && { marks: [...el.children].map((m) => m.className), count: el.getAttribute('aria-label') };
  }, id);
  await page.waitForFunction(() => document.querySelectorAll('.snp-week i').length === 14, null, { timeout: 30000 });
  // The strip's week: Monday of the first game day, for seven days (later games the fake moved past it drop out).
  const firstDay = data.scores.map((g) => g.date).sort()[0];
  const monday = Date.parse(`${firstDay}T12:00:00Z`) - ((new Date(`${firstDay}T12:00:00Z`).getUTCDay() + 6) % 7) * 864e5;
  const inWeek = (g) => Date.parse(`${g.date}T12:00:00Z`) < monday + 7 * 864e5;
  const lal = data.scores.filter((g) => plays('LAL')(g) && inWeek(g));
  // A game played wears its score's color, by the league's scoring.
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${LEAGUE}`)).json();
  const fpts = (stats) => Object.entries(stats).reduce((sum, [k, v]) => sum + v * (league.scoring_settings[k] ?? 0), 0);
  // Score colors are the league's own (the thirds of its starters' recent games), as the extension worked them out.
  const tiers = await page.evaluate(() => {
    let out = null;
    const take = (e) => { out = JSON.parse(e.detail)?.tiers; };
    document.addEventListener('snp:week-schedule', take);
    document.dispatchEvent(new CustomEvent('snp:week-schedule-request', { detail: JSON.stringify({ season: '2026', week: 1 }) }));
    document.removeEventListener('snp:week-schedule', take);
    return out;
  });
  assert.ok(tiers?.all[0] > 5 && tiers.all[1] > tiers.all[0], `score colors from the league's games: ${JSON.stringify(tiers)}`);
  const tier = (points) => (points >= tiers.all[1] ? 'green' : points >= tiers.all[0] ? 'yellow' : 'red');
  const big = fpts(sleeper.weekStats[0].stats);
  await page.waitForFunction((t) => document.querySelector('.player-list-item[data-id="shooter"] .snp-week i.done')?.classList.contains(t), tier(big), { timeout: 30000 });
  const marks = (await strip('shooter')).marks;
  assert.equal(marks.length, 7);
  assert.equal(marks.filter((m) => m !== 'none').length, lal.length, 'one mark per Lakers game');
  assert.deepEqual(marks.filter((m) => m.startsWith('done')), [`done ${tier(big)}`], 'their one game played, in its color');
  assert.ok((await strip('steady')).marks.includes(`done ${tier(fpts(sleeper.weekStats[3].stats))}`));
  const left = marks.filter((m) => m === 'left').length;
  assert.equal((await strip('shooter')).count, `${left} game${left === 1 ? '' : 's'} left this week`);
  // Hovering a mark says the game and its score; one still to play, its tip-off.
  const cardOf = async (selector) => {
    await page.locator(selector).first().hover();
    const card = page.locator('.snp-week-tip');
    await card.waitFor();
    return card.innerText();
  };
  const whole = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const played = await cardOf('.player-list-item[data-id="shooter"] .snp-week i.done');
  assert.match(played, new RegExp(`^\\w{3} (vs|@) \\w+\\s+${whole(big).replace('.', '\\.')}\\n${left} games? left this week$`));
  assert.equal(await page.locator('.snp-week-tip .snp-tip-score').getAttribute('class'), `snp-tip-score ${tier(big)}`);
  await page.screenshot({ path: `${OUT}players-week-hover.png` });
  if (left) assert.match(await cardOf('.player-list-item[data-id="shooter"] .snp-week i.left'), /^\w{3} (vs|@) \w+\s+\d{1,2}:\d\d\s?[AP]M\n/);
  await page.mouse.move(0, 0);
  await page.locator('.snp-week-tip').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => panel.state.playerStatsMap.shooter.Week), left, 'sorts by games left');
  // Shooting: shot volume, which doesn't score, at the end of the table and dimmed,
  // from a +/- at the end of the column header (Sleeper's filter row has no room).
  const shootingBox = page.locator('.table-header .snp-shot-toggle');
  assert.equal(await shootingBox.textContent(), '+');
  assert.equal(await shootingBox.getAttribute('aria-pressed'), 'false');
  assert.match(await shootingBox.getAttribute('title'), /^Show shooting: FGM, FGA, 3PA, FTM, FTA/);
  assert.equal(await page.locator('.filter-row .snp-shooting').count(), 0, 'nothing added to the filter row');
  await shootingBox.click();
  await page.waitForFunction(() => panel.state.statKeys.includes('fta'));
  assert.deepEqual(await labels(), ['FPTS', 'GP', 'Week', 'MIN', 'PTS', '3PM', 'REB', 'AST', 'STL', 'BLK', 'TO', 'Fgm', 'Fga', '3pa', 'Ftm', 'Fta']);
  assert.equal(await shootingBox.textContent(), '−');
  assert.equal(await shootingBox.getAttribute('aria-pressed'), 'true');
  await cellIs('shooter', 'GP', '2');
  assert.equal(await cell('steady', 'GP'), '1');
  // Sleeper leaves Stats sorted by the projection, which isn't a column; it sorts by the FPTS shown instead.
  const order = () => page.locator('.player-list-item').evaluateAll((rows) => rows.map((r) => r.dataset.id));
  // Highest first by what a column shows (picked games included).
  const byShown = (key) => page.evaluate((k) => Object.keys(panel.state.playerStatsMap)
    .sort((a, b) => (panel.state.playerStatsMap[b][k] || -1) - (panel.state.playerStatsMap[a][k] || -1)), key);
  await page.waitForFunction(() => panel.state.sort === 'fpts');
  assert.deepEqual(await order(), ['steady', 'shooter']);
  assert.deepEqual([await cell('shooter', 'pts'), await cell('shooter', 'fga'), await cell('shooter', 'fta')], ['18.0', '17.0', '2.5'], 'the week average, as Sleeper shows it');
  // They don't score, so they're dimmed; Sleeper's own columns and GP aren't.
  const opacity = (id, key) => page.evaluate(([i, k]) =>
    getComputedStyle(document.querySelectorAll(`.player-list-item[data-id="${i}"] .cell`)[panel.state.statKeys.indexOf(k)]).opacity, [id, key]);
  assert.equal(await page.locator('.stat-key-header .label[data-key="fga"]').evaluate((el) => getComputedStyle(el).opacity), '0.5');
  assert.deepEqual([await opacity('shooter', 'fga'), await opacity('shooter', 'pts'), await opacity('shooter', 'GP')], ['0.5', '1', '1']);
  // All 16 columns fit: no sideways scroll, each value under its header.
  const layout = () => page.evaluate(() => {
    const header = document.querySelector('.stat-key-header');
    const labels = [...header.querySelectorAll('.label')].map((l) => l.getBoundingClientRect());
    const box = document.querySelector('.integration-players-panel');
    return {
      header: Math.round(labels.at(-1).right + 2 - header.getBoundingClientRect().right),
      scroll: box.scrollWidth - box.clientWidth,
      rows: [...document.querySelectorAll('.player-list-item')].map((row) => {
        const cells = [...row.querySelectorAll('.cell')].map((c) => c.getBoundingClientRect());
        return { offsets: [...new Set(labels.map((l, i) => Math.round(cells[i].x - l.x)))], overflow: Math.round(cells.at(-1).right + 2 - row.getBoundingClientRect().right) };
      }),
    };
  });
  const fits = async () => {
    const { header, scroll, rows } = await layout();
    assert.ok(header <= 0, `the last header fits (${header}px over)`);
    assert.ok(scroll <= 0, `no sideways scroll (${scroll}px)`);
    for (const row of rows) {
      assert.deepEqual(row.offsets, [0], 'each value right under its label');
      assert.ok(row.overflow <= 0, `the last column fits (${row.overflow}px over)`);
    }
  };
  await fits();

  // The week's switch sits in the table's corner; Best and Worst swap in a single game, in whole numbers.
  const pick = page.locator('.table-header .snp-week-pick');
  assert.deepEqual(await pick.locator('button').allTextContents(), ['Avg', 'Best', 'Worst']);
  assert.equal(await pick.locator('[aria-checked="true"]').textContent(), 'Avg');
  // Centered on the labels' text, not their padded box, and inside the header.
  const centers = await page.evaluate(() => {
    const mid = (el) => { const b = el.getBoundingClientRect(); return b.top + b.height / 2; };
    const header = document.querySelector('.table-header').getBoundingClientRect();
    const box = document.querySelector('.snp-week-pick').getBoundingClientRect();
    return { pick: mid(document.querySelector('.snp-week-pick')), text: mid(document.querySelector('.stat-key-header > .label > span')), inside: box.top >= header.top && box.bottom <= header.bottom };
  });
  assert.ok(Math.abs(centers.pick - centers.text) <= 1, `centered on the labels (${centers.pick} vs ${centers.text})`);
  assert.ok(centers.inside, 'within the header');
  await page.screenshot({ path: `${OUT}players-stats-week.png` });
  await pick.locator('button', { hasText: 'Best' }).click();
  await cellIs('shooter', 'pts', '30');
  assert.ok(!(await labels()).includes('GP'), 'one game each');
  assert.deepEqual(await order(), await byShown('fpts'), 'sorted by the best game\'s FPTS');
  assert.deepEqual([await cell('shooter', 'sp'), await cell('shooter', 'fga'), await cell('shooter', 'fta'), await cell('steady', 'pts')], ['33', '20', '5', '20']);
  assert.equal(await pick.locator('[aria-checked="true"]').textContent(), 'Best');
  await fits();
  await page.screenshot({ path: `${OUT}players-stats-best.png` });
  await pick.locator('button', { hasText: 'Worst' }).click();
  await cellIs('shooter', 'pts', '6');
  assert.deepEqual(await order(), ['steady', 'shooter'], 'the shooter\'s worst game sinks them');
  assert.deepEqual([await cell('shooter', 'fga'), await cell('shooter', 'fta')], ['14', '0'], 'no free throws that game');
  // A column sort carries over: by PTS, then the best games.
  await page.locator('.stat-key-header .label[data-key="pts"]').click();
  await pick.locator('button', { hasText: 'Best' }).click();
  await cellIs('shooter', 'pts', '30');
  assert.equal(await page.evaluate(() => panel.state.sort), 'pts');
  assert.deepEqual(await order(), ['shooter', 'steady'], '30 points beats 20');
  await pick.locator('button', { hasText: 'Avg' }).click();
  await cellIs('shooter', 'pts', '18.0');
  await cellIs('shooter', 'GP', '2');
  assert.equal(await page.locator('.player-list-item [data-snp-cell]').count(), 4, 'only GP and the week are drawn over');
  assert.deepEqual(await order(), ['steady', 'shooter'], 'back to the averages, still by PTS');
  // Sorted by GP, Best drops the column, so FPTS takes over; back on Avg it stays FPTS.
  await page.locator('.stat-key-header .label[data-key="GP"]').click();
  assert.deepEqual(await order(), ['shooter', 'steady']);
  await pick.locator('button', { hasText: 'Best' }).click();
  await page.waitForFunction(() => panel.state.sort === 'fpts');
  assert.deepEqual(await order(), await byShown('fpts'));
  await pick.locator('button', { hasText: 'Avg' }).click();
  await cellIs('shooter', 'pts', '18.0');

  // The whole season has no switch or GP, and Projection has no volume columns.
  await page.locator('.table-header .snp-week-pick button', { hasText: 'Best' }).click();
  await cellIs('shooter', 'pts', '30');
  await page.evaluate(() => panel.setState({ statInterval: 'season' }));
  await pick.waitFor({ state: 'detached' });
  await cellIs('shooter', 'pts', '18.0');
  assert.ok(!(await labels()).includes('GP'));
  assert.ok(!(await labels()).includes('Week'), 'no week strip for a season');
  assert.equal(await page.locator('.player-list-item [data-snp-cell]').count(), 0, 'Sleeper\'s numbers again');
  await page.evaluate(() => panel.setState({ statType: 'proj', statInterval: 1, statKeys: ['fpts_proj', 'sp', 'pts', 'tpm', 'reb', 'ast', 'stl', 'blk', 'to'], sort: 'fpts_proj' }));
  await page.waitForFunction(() => !panel.state.statKeys.includes('fga'));
  assert.deepEqual(await labels(), ['FPTS', 'Week', 'MIN', 'PTS', '3PM', 'REB', 'AST', 'STL', 'BLK', 'TO'], 'a week\'s projection: games left, no shooting');
  assert.equal(await shootingBox.count(), 0, 'Shooting is a Stats thing');
  await fits();
  await page.screenshot({ path: `${OUT}players-proj-week.png` });
  await forgetPlayersView();
  sleeper.weekStats = null;
  sleeper.midWeek = false;
  documentBody = LOGGED_OUT;
});

test('players tab: a team picker beside the search, and rostered players show their team', async () => {
  const STAT_KEYS = ['fpts', 'sp', 'pts', 'tpm', 'reb', 'ast', 'stl', 'blk', 'to'];
  documentBody = playersTable([
    { id: 'mine', pos: 'PG', team: 'LAL', owner: 'Cookie Monster', stats: { fpts: 30, pts: 30 } },
    { id: 'theirs', pos: 'SG', team: 'BOS', owner: 'Cling Kong', stats: { fpts: 25, pts: 25 } },
    { id: 'alsoTheirs', pos: 'C', team: 'MIA', owner: 'Cling Kong', stats: { fpts: 20, pts: 20 } },
    { id: 'free', pos: 'SF', team: 'NYK', stats: { fpts: 15, pts: 15 } },
  ], { statType: 'stat', statInterval: 1, statKeys: STAT_KEYS, sort: 'fpts' });
  await forgetPlayersView();
  await page.goto(PLAYERS_URL);
  const rows = () => page.locator('.player-list-item').evaluateAll((els) => els.map((r) => r.dataset.id));
  const picker = page.locator('.header-top .snp-team-pick');
  await picker.waitFor({ timeout: 30000 });
  await page.waitForFunction(() => panel.state.statKeys.includes('Week'));
  assert.equal(await page.evaluate(() => document.querySelector('.snp-team-pick').previousElementSibling.className), 'player-search-wrapper', 'right after Find player');
  assert.equal(await picker.locator('.snp-team-button').innerText(), 'All teams');
  // Rostered players carry their team: its avatar (or initial) and name, in place of Sleeper's arrow and username.
  const owner = page.locator('.player-list-item[data-id="theirs"] .owner');
  await owner.locator('.snp-owner').waitFor();
  assert.equal(await owner.locator('.snp-owner > span:last-child').textContent(), 'Cling Kong');
  assert.equal(await owner.locator('.snp-owner .snp-owner-avatar').evaluate((el) => el.getBoundingClientRect().width), 16, 'big enough to tell teams apart');
  assert.equal(await owner.locator('i.fa-arrow-right').isVisible(), false);
  assert.equal(await page.locator('.player-list-item[data-id="free"] .snp-owner').count(), 0, 'free agents have none');
  // Picking a team narrows the list to its players, through Sleeper's own owner filter.
  await picker.locator('.snp-team-button').click();
  assert.deepEqual(await picker.locator('.snp-team-menu button b').allTextContents(), ['All teams', 'Cling Kong', 'Cookie Monster']);
  await page.screenshot({ path: `${OUT}players-team-menu.png` });
  await picker.locator('.snp-team-menu button', { hasText: 'Cling Kong' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.player-list-item').length === 2);
  assert.deepEqual(await rows(), ['theirs', 'alsoTheirs']);
  assert.equal(await picker.locator('.snp-team-button .snp-team-name').textContent(), 'Cling Kong');
  assert.equal(await picker.locator('.snp-team-menu').isVisible(), false, 'the menu closes');
  assert.deepEqual(await page.evaluate(() => [panel.state.filterByUser, panel.state.hideOwned]), [true, false]);
  // Arrow keys go through the teams, A to Z, and stop at the last and the first; not while typing in Find player.
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.querySelector('.snp-team-button .snp-team-name')?.textContent === 'Cookie Monster');
  assert.deepEqual(await rows(), ['mine']);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  assert.equal(await picker.locator('.snp-team-button .snp-team-name').textContent(), 'Cookie Monster', 'the last team stays');
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => document.querySelector('.snp-team-button .snp-team-name')?.textContent === 'Cling Kong');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  assert.equal(await picker.locator('.snp-team-button .snp-team-name').textContent(), 'Cling Kong', 'the first team stays');
  await page.locator('.player-search input').focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  assert.equal(await picker.locator('.snp-team-button .snp-team-name').textContent(), 'Cling Kong', 'typing keeps the team');
  await page.locator('.player-search input').blur();
  await page.screenshot({ path: `${OUT}players-team-picked.png` });
  // It comes back next time, with the rest of the view.
  await page.waitForTimeout(700);
  await page.goto(PLAYERS_URL);
  await page.waitForFunction(() => document.querySelectorAll('.player-list-item').length === 2, null, { timeout: 30000 });
  assert.equal(await picker.locator('.snp-team-button .snp-team-name').textContent(), 'Cling Kong');
  // Free agents (Sleeper's hideOwned) and a team can't both hold: the team pick lets go.
  await page.evaluate(() => panel.setState({ hideOwned: true }));
  await page.waitForFunction(() => document.querySelector('.snp-team-button .snp-team-name')?.textContent === 'All teams');
  assert.deepEqual(await rows(), ['free']);
  // All teams again.
  await page.evaluate(() => panel.setState({ hideOwned: false }));
  await picker.locator('.snp-team-button').click();
  await picker.locator('.snp-team-menu button', { hasText: 'All teams' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.player-list-item').length === 4);
  await forgetPlayersView();
  documentBody = LOGGED_OUT;
});

test("players tab: a search finds players Sleeper's list leaves out (no projection for the week), and lets them go with the search", async () => {
  documentBody = playersTable([{ id: 'guard', pos: 'PG', team: 'LAL', stats: { fpts: 10, fpts_proj: 12, pts: 10 } }], { statType: 'proj', statInterval: 3, sort: 'fpts_proj' });
  await forgetPlayersView();
  await page.goto(PLAYERS_URL);
  const rows = () => page.locator('.player-list-item').evaluateAll((els) => els.map((r) => r.dataset.id));
  await page.waitForFunction(() => panel.state.statKeys.includes('fpts_proj') && document.querySelector('.snp-team-pick'), null, { timeout: 30000 });
  assert.deepEqual(await rows(), ['guard']);
  // Dalton Knecht: a two-way player with no projection in any week, so not in Sleeper's list.
  await page.evaluate(() => panel.setState({ searchTerm: 'knecht' }));
  await page.waitForFunction(() => [...document.querySelectorAll('.player-list-item')].some((r) => r.dataset.id === '2709'), null, { timeout: 15000 });
  await page.evaluate(() => panel.setState({ searchTerm: '' }));
  await page.waitForFunction(() => document.querySelectorAll('.player-list-item').length === 1 && document.querySelector('.player-list-item').dataset.id === 'guard');
  assert.deepEqual(await rows(), ['guard'], 'the extra row goes with the search');
  documentBody = LOGGED_OUT;
});

test('NFL players tab: a Last 5 column of weekly scores in the league\'s colors, a team picker and team lines', async () => {
  const NFL_KEYS = ['fpts', 'rush_att', 'rush_yd', 'rush_td', 'rec', 'rec_tgt', 'rec_yd', 'rec_td', 'pass_cmp', 'pass_att', 'pass_yd', 'pass_td'];
  // Three made-up players' games, added to Sleeper's real weekly stats (which the score colors come from).
  // The QB throws for 300 and 2 TDs some weeks, 150 and none others; the TE has a bye in week 4 and sat week 5.
  const games = {
    qbx: { 2: { pass_yd: 300, pass_td: 2 }, 3: { pass_yd: 150 }, 4: { pass_yd: 300, pass_td: 2 }, 5: { pass_yd: 150 }, 6: { pass_yd: 225, pass_td: 1 } },
    tex: { 2: { rec: 6, rec_yd: 80, rec_td: 1 }, 3: { rec: 2, rec_yd: 15 }, 6: { rec: 4, rec_yd: 40 } },
    rbx: { 2: { rush_yd: 20 }, 3: { rush_yd: 20 }, 4: { rush_yd: 20 }, 5: { rush_yd: 20 }, 6: { rush_yd: 120, rush_td: 1 } },
  };
  const info = { qbx: ['QB', 'DET'], tex: ['TE', 'KC'], rbx: ['RB', 'SF'] };
  await context.route(/api\.sleeper\.app\/stats\/nfl\/2026\/\d+/, async (route) => {
    const week = Number(route.request().url().match(/\/2026\/(\d+)/)[1]);
    const res = await route.fetch();
    const rows = await res.json();
    for (const [id, byWeek] of Object.entries(games)) {
      if (byWeek[week]) rows.push({ player_id: id, team: info[id][1], opponent: 'XXX', week, player: { position: info[id][0], fantasy_positions: [info[id][0]] }, stats: { gp: 1, ...byWeek[week] } });
    }
    return route.fulfill({ response: res, json: rows });
  });
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: '2026', season_type: 'regular', week: 7, display_week: 7, leg: 7 } }));
  const schedule = (byWeek) => Object.fromEntries(Object.entries(byWeek).map(([w, opp]) => [`week_${w}`, opp]));
  const schedulesMap = {
    DET: schedule({ 2: '@BUF', 3: 'NYJ', 4: '@CAR', 5: '@ARI', 6: 'BYE', 7: 'GB' }),
    KC: schedule({ 2: 'LV', 3: '@DEN', 4: 'BYE', 5: 'LAC', 6: '@NYJ', 7: 'SEA' }),
    SF: schedule({ 2: 'NO', 3: '@LAR', 4: 'ARI', 5: '@SEA', 6: 'DAL', 7: '@ATL' }),
  };
  // DET's week 6 is a bye here, so the QB's week 6 game above is someone else's (it doesn't show).
  delete games.qbx[6];
  const stats = (fpts) => ({ fpts, rush_att: 1 });
  documentBody = playersTable([
    // Live, in the red zone, as Sleeper marks it.
    { id: 'qbx', pos: 'QB', team: 'DET', owner: 'Cookie Monster', stats: stats(20), game: '5:28 4th 13-43 vs TB', redZone: true },
    { id: 'tex', pos: 'TE', team: 'KC', owner: 'Cling Kong', stats: stats(12) },
    { id: 'rbx', pos: 'RB', team: 'SF', stats: stats(8), rookie: true },
  ], {
    statType: 'stat', statInterval: 6, statKeys: NFL_KEYS, sort: 'fpts',
    // As in a chopped league: the latest chop's players (the TE has been picked up since).
    choppedData: { latestChoppedPlayersMap: { rbx: true, tex: true }, latestElmininationWeek: 6 },
  }, {
    leagueId: NFL_LEAGUE, sport: 'nfl', leg: 7, schedulesMap,
    sections: [['fantasy', 96], ['rushing', 160], ['receiving', 197], ['passing', 55]],
  });
  const NFL_PLAYERS_URL = `https://sleeper.com/leagues/${NFL_LEAGUE}/players`;
  await page.goto(NFL_PLAYERS_URL);
  // Last on week 6 in Stats (else it would open on Projection for the current week).
  await page.evaluate((id) => localStorage.setItem(`snp:players-view:${id}`, JSON.stringify({ statType: 'stat', season: '2026', interval: 6, current: false })), NFL_LEAGUE);
  await page.goto(NFL_PLAYERS_URL);
  await page.waitForFunction(() => panel.state.statKeys.includes('Last 5'), null, { timeout: 30000 });
  assert.deepEqual(await page.evaluate(() => panel.state.statKeys), ['fpts', 'Last 5', ...NFL_KEYS.slice(1)], 'right after FPTS; no NBA extras');
  // Shown once it's all in, with no layout shift.
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-snp-players-pending'), null, { timeout: 30000 });
  assert.equal(await page.locator('.snp-week-pick, .snp-shot-toggle').count(), 0);
  await page.waitForFunction(() => document.querySelectorAll('.snp-recent i').length === 15, null, { timeout: 30000 });
  // The extension's numbers: the weeks shown, everyone's scores, and the league's colors.
  const recent = await page.evaluate(() => {
    let out = null;
    const take = (e) => { out = JSON.parse(e.detail); };
    document.addEventListener('snp:recent-weeks', take);
    document.dispatchEvent(new CustomEvent('snp:recent-weeks-request', { detail: JSON.stringify({ season: '2026', week: 6 }) }));
    document.removeEventListener('snp:recent-weeks', take);
    return out;
  });
  assert.deepEqual(recent.weeks, [2, 3, 4, 5, 6], 'the five weeks through the one picked');
  for (const pos of ['QB', 'TE', 'RB']) {
    const [lo, hi] = recent.tiers.positions[pos];
    assert.ok(lo > 0 && hi > lo, `${pos} has its own colors: ${lo} / ${hi}`);
  }
  // Scored with the league's settings (as Sleeper's own FPTS are).
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}`)).json();
  const fpts = (s) => Object.entries(s).reduce((sum, [k, v]) => sum + v * (league.scoring_settings[k] ?? 0), 0);
  const tier = (pos, points) => {
    const [lo, hi] = recent.tiers.positions[pos];
    return points >= hi ? 'green' : points >= lo ? 'yellow' : 'red';
  };
  const marks = (id) => page.locator(`.player-list-item[data-id="${id}"] .snp-recent i`).evaluateAll((els) => els.map((m) => m.className));
  const expect = (id, byes = []) => recent.weeks.map((w) => (byes.includes(w) ? 'none' : games[id][w] ? `done ${tier(info[id][0], fpts(games[id][w]))}` : 'done dnp'));
  assert.deepEqual(await marks('qbx'), expect('qbx', [6]), 'a bye is a faint mark');
  assert.deepEqual(await marks('tex'), expect('tex', [4]), 'a week sat out is gray');
  assert.deepEqual(await marks('rbx'), expect('rbx'));
  assert.equal(new Set(await marks('qbx')).size > 1, true, 'good and bad weeks read apart');
  // Hovering a mark: the week, the opponent and the score, in its color.
  await page.locator('.player-list-item[data-id="qbx"] .snp-recent i').nth(3).hover();
  const tip = page.locator('.snp-week-tip');
  await tip.waitFor();
  assert.equal(await tip.locator('b').textContent(), 'Week 5 @ ARI');
  assert.equal(await tip.locator('.snp-tip-score').textContent(), String(fpts(games.qbx[5])));
  assert.match(await tip.locator('.snp-tip-foot').textContent(), /a game over 4 weeks$/);
  await page.locator('.player-list-item[data-id="tex"] .snp-recent i').nth(2).hover();
  assert.deepEqual([await tip.locator('b').textContent(), await tip.locator('.snp-tip-head span').textContent()], ['Week 4', 'Bye']);
  // The Fantasy group header spans FPTS and Last 5, centered over them; the others follow their own columns.
  const spans = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const labels = [...document.querySelectorAll('.stat-key-header > .label')].map(box);
    const at = (cls) => box(document.querySelector(`.section-header > .${cls}`));
    return { fantasy: [at('fantasy'), labels[0], labels[1]], rushing: [at('rushing'), labels[2], labels[4]], passing: [at('passing'), labels[9], labels[12]] };
  });
  for (const [name, [group, first, last]] of Object.entries(spans)) {
    assert.ok(Math.abs(group.left - first.left) <= 1 && Math.abs(group.right - last.right) <= 1, `${name} spans its columns`);
  }
  // Each row's name, position, game and team lines fit its 52px; the RZ mark stays on the game line.
  const overflow = await page.evaluate(() => [...document.querySelectorAll('.player-list-item')].filter((row) => {
    const box = row.getBoundingClientRect();
    return [...row.querySelectorAll('.name-container > *')].some((el) => el.getBoundingClientRect().bottom > box.bottom + 0.5);
  }).map((row) => row.dataset.id));
  assert.deepEqual(overflow, [], 'nothing spills out of a row');
  const rz = await page.evaluate(() => {
    const line = document.querySelector('.player-list-item[data-id="qbx"] .game-schedule-live-description');
    const mark = line.querySelector('.rz').getBoundingClientRect();
    return { mark: [mark.width, mark.height], line: line.getBoundingClientRect().height };
  });
  assert.ok(rz.mark[0] < 24 && rz.mark[1] <= 12 && rz.line <= 13, `a small mark on the game line: ${JSON.stringify(rz)}`);
  // Values line up under their labels.
  const misaligned = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.stat-key-header > .label')];
    const cells = [...document.querySelector('.player-list-item').querySelectorAll(':scope > .cell')];
    return labels.map((l, i) => Math.abs((l.getBoundingClientRect().left + l.getBoundingClientRect().right) / 2 - (cells[i].getBoundingClientRect().left + cells[i].getBoundingClientRect().right) / 2)).filter((d) => d > 1);
  });
  assert.deepEqual(misaligned, []);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}players-nfl.png` });
  // Sorting by Last 5 sorts by points a game over those weeks.
  await page.locator('.stat-key-header > .label', { hasText: 'Last 5' }).click();
  const avg = (id) => recent.avg[id];
  const order = await page.locator('.player-list-item').evaluateAll((els) => els.map((r) => r.dataset.id));
  assert.deepEqual(order, ['qbx', 'tex', 'rbx'].sort((a, b) => avg(b) - avg(a)));
  // In a chopped league, a red axe after the name of each chopped player no one has picked up.
  await page.locator('.player-list-item[data-id="rbx"] .name .snp-chop').waitFor();
  assert.equal(await page.locator('.player-list-item[data-id="rbx"] .snp-chop').getAttribute('title'), 'Chopped in week 6: on waivers');
  assert.equal(await page.locator('.snp-chop').count(), 1, 'only the chopped player still on waivers');
  // Sleeper's Chopped filter's list loses the TE, claimed since, as on Sleeper's app.
  assert.deepEqual(await page.evaluate(() => Object.keys(panel.state.choppedData.latestChoppedPlayersMap)), ['rbx']);
  // The axe and Sleeper's rookie badge sit side by side.
  const [axe, rookie] = await Promise.all(['.snp-chop', '.rookie-label'].map((sel) => page.locator(`.player-list-item[data-id="rbx"] ${sel}`).boundingBox()));
  assert.ok(rookie.x + rookie.width <= axe.x || axe.x + axe.width <= rookie.x, `no overlap (rookie ${rookie.x}-${rookie.x + rookie.width}, axe ${axe.x}-${axe.x + axe.width})`);
  await page.locator('.player-table').screenshot({ path: `${OUT}nfl-players-chopped.png` });
  // The team picker and team lines, as on the NBA Players tab.
  const picker = page.locator('.header-top .snp-team-pick');
  await picker.locator('.snp-team-button').click();
  await picker.locator('.snp-team-menu button', { hasText: 'Cling Kong' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.player-list-item').length === 1);
  assert.equal(await page.locator('.player-list-item[data-id="tex"] .snp-owner > span:last-child').textContent(), 'Cling Kong');
  await context.unroute(/api\.sleeper\.app\/stats\/nfl\/2026\/\d+/);
  await context.unroute('https://api.sleeper.app/v1/state/nfl');
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('snp:players-view:')).forEach((k) => localStorage.removeItem(k)));
  documentBody = LOGGED_OUT;
});

const nflPanel = (sel = '') => `#sleeper-nfl-panel ${sel}`;

test('NFL team tab: a league from a past season opens on its last scored week, played, with its points', async () => {
  // Sleeper a season on: the league's season is over.
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}`)).json();
  const last = league.settings.last_scored_leg;
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: String(Number(league.season) + 1), league_season: String(Number(league.season) + 1), season_type: 'regular', week: 3, display_week: 3, leg: 3 } }));
  documentBody = nflTeamTab({ wrapped: true });
  await page.goto(NFL_TEAM_URL);
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  await page.locator(nflPanel('.week-label b')).filter({ hasText: `Week ${last}` }).waitFor();
  assert.equal(await page.locator(nflPanel('.week-label .ahead')).count(), 0, 'not upcoming');
  // Each week before it was played too: stats read, points on the team card.
  await page.locator(nflPanel('.week-nav [data-action="prev"]')).click();
  await page.locator(nflPanel('.week-label b')).filter({ hasText: `Week ${last - 1}` }).waitFor({ timeout: 30000 });
  await page.waitForFunction(() => {
    const pts = document.querySelector('#sleeper-nfl-panel').shadowRoot.querySelector('.team-card .pts');
    return Number(pts?.textContent) > 0;
  }, null, { timeout: 30000 });
  await context.unroute('https://api.sleeper.app/v1/state/nfl');
  documentBody = LOGGED_OUT;
});

test('NFL team tab: the compact NBA layout in place of Sleeper\'s, any team from the picker, and Sleeper\'s own view a click away', async () => {
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: '2026', season_type: 'regular', week: 7, display_week: 7, leg: 7 } }));
  documentBody = nflTeamTab({ wrapped: true });
  await page.goto(NFL_TEAM_URL);
  // Out of sight as soon as the league is known to be NFL, while ours is still loading, so nothing shifts.
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-snp-hide-nfl-tab'), null, { timeout: 30000 });
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), false);
  assert.equal(await page.locator('#sleeper-nfl-panel').count(), 1, 'ours holds its place');
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), false, "Sleeper's own tab is hidden, still on the page");
  assert.equal(await page.locator('.team-roster').count(), 1);
  const [rosters, users, league] = await Promise.all(['rosters', 'users', ''].map(async (x) => (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}${x ? `/${x}` : ''}`)).json()));
  const slots = league.roster_positions.filter((p) => p !== 'BN');
  // A row per starter, slot by slot, then the bench; every player named.
  const starters = page.locator(nflPanel('.card.nfl')).filter({ has: page.locator('.slot:not(.bn):not(.ir):not(.tx)') });
  assert.equal(await starters.count(), slots.length);
  assert.equal(await page.locator(nflPanel('.card.nfl .name')).filter({ hasText: /^Player #/ }).count(), 0, 'names from Sleeper\'s rows');
  // Compact: a row is two short lines.
  const heights = await page.locator(nflPanel('.card.nfl')).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  assert.ok(Math.max(...heights) <= 48, `rows at most 48px, as on NBA (${Math.max(...heights)})`);
  assert.match(await page.locator(nflPanel('.card.nfl .line2')).first().textContent(), /\d+% Start\s*\|\s*\d+% Rostered/);
  await page.screenshot({ path: `${OUT}nfl-team.png` });
  // Last week: every game final, points in their score colors.
  await page.locator(nflPanel('.week-nav [data-action="prev"]')).click();
  await page.locator(nflPanel('.week-label b')).filter({ hasText: 'Week 6' }).waitFor({ timeout: 30000 });
  await page.locator(nflPanel('.nfl-game.done')).first().waitFor({ timeout: 30000 });
  assert.match(await page.locator(nflPanel('.nfl-game.done b')).first().textContent(), /· Final [WLT] \d+-\d+$/);
  assert.ok(await page.locator(nflPanel('.week-pts b.tier')).count() > 0, 'finished games in their score colors');
  // Any team from the picker, with its avatar and name, A to Z; arrow keys go through them.
  const name = (r) => users.find((u) => u.user_id === r.owner_id)?.metadata?.team_name || users.find((u) => u.user_id === r.owner_id)?.display_name;
  const teams = rosters.map(name).sort((a, b) => a.localeCompare(b)).map((x) => x.trim());
  await page.locator(nflPanel('.tp-button')).click();
  assert.deepEqual((await page.locator(nflPanel('.tp-menu [data-pick-roster] b')).allTextContents()).map((x) => x.trim()), teams);
  await page.locator(nflPanel('.tp-menu [data-pick-roster]')).nth(2).click();
  await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: teams[2] }).waitFor();
  await page.keyboard.press('ArrowDown');
  await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: teams[3] }).waitFor();
  // A player's name opens Sleeper's own player card, for that player.
  const firstId = await page.locator(nflPanel('.card.nfl .line1 button.name')).first().getAttribute('data-player');
  await page.locator(nflPanel('.card.nfl .line1 button.name')).first().click();
  await page.waitForFunction(() => window.__nflModals.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__nflModals[0]), { type: 'PlayerCard', playerId: firstId, ids: [firstId], known: true });
  // Logged out, nothing to edit.
  assert.equal(await page.locator(nflPanel('button.slot, .optimize')).count(), 0);
  // Sleeper's own tab, and back.
  await page.locator(nflPanel('[data-action="sleeper-view"]')).click();
  await page.locator('.postdraft-panel > .scrollbar-container').waitFor();
  assert.equal(await page.locator('#sleeper-nfl-panel').count(), 0);
  await page.reload();
  await page.locator('#snp-nfl-back').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('#sleeper-nfl-panel').count(), 0, 'remembered');
  await page.locator('#snp-nfl-back').click();
  await page.locator(nflPanel('.team-card')).waitFor();
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), false);
  documentBody = LOGGED_OUT;  await context.unroute('https://api.sleeper.app/v1/state/nfl');
});

test('NFL team tab, logged in: your lineup swaps from its slot badges and Optimize lineup sits in the toolbar, as on NBA', async () => {
  const live = await (await fetch('https://api.sleeper.app/v1/state/nfl')).json();
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  const mine = rosters.find((r) => r.owner_id === me.user_id);
  sleeper.me = me.user_id;
  // Sleeper's Team tab on next week, when nobody has kicked off (the live week's next, since its games are real).
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: live.season, season_type: 'regular', week: live.week, display_week: live.week, leg: live.week } }));
  documentBody = nflTeamTab({ wrapped: true, rosterId: mine.roster_id, round: live.week + 1, token: true });
  await page.goto(NFL_TEAM_URL);
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  // The team last picked from the picker (in the test before) comes back, as on NBA; the arrow keys' was just for then.
  const nameOf = (r) => { const u = users.find((x) => x.user_id === r.owner_id); return (u?.metadata?.team_name || u?.display_name || '').trim(); };
  const picked = rosters.map(nameOf).sort((a, b) => a.localeCompare(b))[2];
  await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: picked }).waitFor();
  // "My team" goes back to yours.
  if (picked !== nameOf(mine)) await page.locator(nflPanel('.my-team')).click();
  await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: me.metadata?.team_name || me.display_name }).waitFor();
  // This week isn't the one Sleeper's Team tab shows, so it can't be edited from here.
  assert.equal(await page.locator(nflPanel('button.slot')).count(), 0);
  await page.locator(nflPanel('.week-nav [data-action="next"]')).click();
  await page.locator(nflPanel('.week-label b')).filter({ hasText: `Week ${live.week + 1}` }).waitFor();
  await page.locator(nflPanel('button.slot')).first().waitFor({ timeout: 30000 });
  // Optimize lineup, in the toolbar as on the NBA Team tab, opens the dialog.
  const optimize = page.locator(nflPanel('.tools button.optimize'));
  assert.equal(await optimize.textContent(), 'Optimize lineup');
  await optimize.click();
  await page.locator(nflDialog('.os-row')).first().waitFor();
  await page.keyboard.press('Escape');
  await page.locator(nflDialog('.modal')).waitFor({ state: 'detached' });
  // A swap: a starter's badge, then one of the highlighted players.
  await page.locator(nflPanel('.card.nfl button.slot')).first().click();
  await page.locator(nflPanel('.card.nfl.target')).first().waitFor();
  assert.match(await page.locator(nflPanel('.rhead .hint')).first().textContent(), /Pick a player to swap with .+ · Esc to cancel/);
  await page.screenshot({ path: `${OUT}nfl-team-swap.png` });
  const before = await page.evaluate(() => window.__nflSaves.length);
  await page.locator(nflPanel('.card.nfl.target button.slot')).first().click();
  await page.locator(nflPanel('.notice.ok')).waitFor({ timeout: 30000 });
  const notices = await page.evaluate(() => ['sleeper-nfl-panel', 'sleeper-nfl-dialog']
    .flatMap((id) => [...(document.getElementById(id)?.shadowRoot.querySelectorAll('.notice') || [])])
    .filter((n) => n.checkVisibility()).length);
  assert.equal(notices, 1, 'the save says so once, in the tab');
  const saves = await page.evaluate(() => window.__nflSaves);
  assert.equal(saves.length, before + 1);
  const [leagueId, rosterId, round] = saves.at(-1);
  assert.deepEqual([leagueId, rosterId, round], [NFL_LEAGUE, mine.roster_id, live.week + 1], "through Sleeper's own updateMatchupLeg");
  assert.notDeepEqual(saves.at(-1)[4], mine.starters, 'the lineup changed');
  await context.unroute('https://api.sleeper.app/v1/state/nfl');
  sleeper.me = null;
  documentBody = LOGGED_OUT;
});

test('NFL team tab, logged in: a player dropped through Sleeper\'s own page leaves the roster without a reload', async () => {
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  const mine = rosters.find((r) => r.owner_id === me.user_id);
  sleeper.me = me.user_id;
  documentBody = nflTeamTab({ wrapped: true, rosterId: mine.roster_id, token: true });
  await page.goto(NFL_TEAM_URL);
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  if (await page.locator(nflPanel('.my-team')).count()) await page.locator(nflPanel('.my-team')).click();
  const benched = mine.players.find((id) => !mine.starters.includes(id) && !(mine.taxi || []).includes(id));
  assert.ok(benched, 'a bench player to drop');
  const row = page.locator(nflPanel(`button[data-player="${benched}"]`));
  await row.first().waitFor({ timeout: 30000 });
  try {
    // Sleeper's page sends its mutations over XMLHttpRequest, as { operationName, variables, query }.
    // One that isn't a roster move changes nothing: the player stays though Sleeper no longer lists him.
    sleeper.nflDropped[NFL_LEAGUE] = [benched];
    const send = (operationName) => page.evaluate(({ operationName, token, league }) => new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', 'https://sleeper.com/graphql');
      xhr.setRequestHeader('content-type', 'application/json');
      xhr.setRequestHeader('authorization', token);
      xhr.onloadend = resolve;
      xhr.send(JSON.stringify({ operationName, variables: {}, query: `mutation ${operationName} {\n  ${operationName}(league_id: "${league}") { status }\n}` }));
    }), { operationName, token: FAKE_TOKEN, league: NFL_LEAGUE });
    await send('create_message');
    await page.waitForTimeout(1000);
    assert.ok(await row.count(), 'a mutation that moves no player reads nothing again');
    // The drop itself: the rosters are read again and he's gone.
    await send('league_create_transaction');
    await row.first().waitFor({ state: 'detached', timeout: 15000 });
  } finally {
    sleeper.nflDropped = {};
  }
});

test('NFL team tab, logged in: a week ahead of the one Sleeper edits is yours to set and to Optimize, saved to that week', async () => {
  const live = await (await fetch('https://api.sleeper.app/v1/state/nfl')).json();
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  const mine = rosters.find((r) => r.owner_id === me.user_id);
  sleeper.me = me.user_id;
  sleeper.nflLegs = true;
  sleeper.nflSubs = null;
  const next = live.week + 1;
  // Sleeper's Team tab is on the week that's on; next week's games are all still to come.
  sleeper.beforeTipoff = true;
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: live.season, season_type: 'regular', week: live.week, display_week: live.week, leg: live.week } }));
  // A bench player of yours projected a monster game next week, so Optimize must start him.
  const bench = mine.players.filter((id) => !mine.starters.includes(id) && !(mine.taxi || []).includes(id));
  let star = null;
  const projections = new RegExp(`api\\.sleeper\\.app/projections/nfl/${live.season}/${next}\\b`);
  await context.route(projections, async (route) => {
    const res = await route.fetch();
    const rows = await res.json();
    star ??= bench.find((id) => rows.some((r) => String(r.player_id) === id && !['K', 'DEF'].includes(r.player?.position)));
    return route.fulfill({ response: res, json: rows.map((r) => (String(r.player_id) === star
      ? { ...r, player: { ...r.player, injury_status: null }, stats: { pass_yd: 1000, pass_td: 20, rush_yd: 1000, rush_td: 20, rec: 50, rec_yd: 1000, rec_td: 20 } } : r)) });
  });
  documentBody = nflTeamTab({ wrapped: true, rosterId: mine.roster_id, round: live.week, token: true });
  try {
    await page.goto(NFL_TEAM_URL);
    await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
    const myName = (me.metadata?.team_name || me.display_name).trim();
    if (!(await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: myName }).count())) await page.locator(nflPanel('.my-team')).click();
    await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: myName }).waitFor();
    // Forward a week: marked upcoming, and yours to set; IR is not.
    await page.locator(nflPanel('.week-nav [data-action="next"]')).click();
    await page.locator(nflPanel('.week-label .ahead')).waitFor({ timeout: 30000 });
    assert.equal(await page.locator(nflPanel('.week-label b')).textContent(), `Week ${next}`);
    await page.locator(nflPanel('button.slot')).first().waitFor({ timeout: 30000 });
    assert.ok(star, 'a bench player with a projection next week');
    assert.equal(await page.locator(nflPanel('.rhead .hint')).first().textContent(), `Tap a position to set your lineup for week ${next}`);
    assert.equal(await page.locator(nflPanel('[data-spot^="r:"], [data-spot^="re:"]')).count(), 0, 'IR stays on the week that is on');
    await page.screenshot({ path: `${OUT}nfl-team-ahead.png` });
    // A swap saves through Sleeper's own action, at next week's round, and says so.
    await page.locator(nflPanel('.card.nfl button.slot[data-spot^="s:"]')).first().click();
    await page.locator(nflPanel('.card.nfl.target')).first().waitFor();
    const before = await page.evaluate(() => window.__nflSaves.length);
    let target = page.locator(nflPanel(`.card.nfl.target button.slot:not([data-spot="b:${star}"])`));
    if (!(await target.count())) target = page.locator(nflPanel('.card.nfl.target button.slot'));
    await target.first().click();
    await page.locator(nflPanel('.notice.ok')).waitFor({ timeout: 30000 });
    assert.match(await page.locator(nflPanel('.notice.ok')).textContent(), new RegExp(`^Saved for week ${next}: `));
    const saves = await page.evaluate(() => window.__nflSaves);
    assert.equal(saves.length, before + 1);
    assert.deepEqual(saves.at(-1).slice(0, 4), [NFL_LEAGUE, mine.roster_id, next, next], "through Sleeper's own updateMatchupLeg, at that round");
    await page.locator(nflPanel('.notice.ok')).waitFor({ state: 'detached', timeout: 5000 });
    // Optimize plans that week from the panel's own projections and saves to it; both buttons say which week.
    const optimize = page.locator(nflPanel('.tools button.optimize'));
    assert.equal(await optimize.getAttribute('title'), `Propose the best starting lineup for week ${next}`);
    assert.equal(await page.locator('#snp-optimize').getAttribute('title'), `Propose the best starting lineup for week ${next}`, "Sleeper's header button too");
    await optimize.click();
    await page.locator(nflDialog('.os-row')).first().waitFor();
    assert.equal(await page.locator(nflDialog('.dialog-head .sub')).textContent(), `Week ${next} · upcoming`);
    const starRow = page.locator(nflDialog('.os-row.swap')).filter({ has: page.locator(`.os-p.in [data-player="${star}"]`) });
    assert.equal(await starRow.count(), 1, `the monster projection (${star}) comes in`);
    assert.match(await starRow.locator('.os-p.in .sub').first().textContent(), /^From bench · (Opp \w+|No game this week)$/);
    await page.screenshot({ path: `${OUT}nfl-optimize-ahead.png` });
    await page.locator(nflDialog('[data-action="apply-lineup"]')).click();
    await page.locator(nflDialog('.modal')).waitFor({ state: 'detached' });
    await page.locator(nflPanel('.notice.ok')).waitFor({ timeout: 30000 });
    assert.match(await page.locator(nflPanel('.notice.ok')).textContent(), new RegExp(`^Saved for week ${next}: `));
    const applied = (await page.evaluate(() => window.__nflSaves)).at(-1);
    assert.deepEqual(applied.slice(0, 4), [NFL_LEAGUE, mine.roster_id, next, next]);
    assert.ok(applied[4].includes(star), 'the star starts');
    // The tab shows the saved lineup at once.
    const starCard = page.locator(nflPanel('.card.nfl')).filter({ has: page.locator(`.line1 [data-player="${star}"]`) }).first();
    assert.doesNotMatch(await starCard.locator('.slot').first().getAttribute('class'), /\bbn\b/, 'shown starting at once');
  } finally {
    await context.unroute(projections);
    await context.unroute('https://api.sleeper.app/v1/state/nfl');
    sleeper.beforeTipoff = false;
    sleeper.nflLegs = false;
    sleeper.nflSubs = null;
    sleeper.me = null;
    documentBody = LOGGED_OUT;
  }
});

test('NFL team tab, logged in: an AutoSub is set from a picked starter and taken off from its chip', async () => {
  const live = await (await fetch('https://api.sleeper.app/v1/state/nfl')).json();
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  sleeper.me = me.user_id;
  sleeper.nflLegs = true;
  sleeper.nflSubs = null;
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: live.season, season_type: 'regular', week: live.week, display_week: live.week, leg: live.week } }));
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const mine = rosters.find((r) => r.owner_id === me.user_id);
  documentBody = nflTeamTab({ wrapped: true, rosterId: mine.roster_id, round: live.week + 1, token: true });
  await page.goto(NFL_TEAM_URL);
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  await page.locator(nflPanel('.week-nav [data-action="next"]')).click();
  await page.locator(nflPanel('.week-label b')).filter({ hasText: `Week ${live.week + 1}` }).waitFor();
  await page.locator(nflPanel('button.slot')).first().waitFor({ timeout: 30000 });
  // Pick a starter that has an AutoSub to set (an unplayed game, a bench player to take over).
  const slots = page.locator(nflPanel('.card.nfl button.slot'));
  let found = false;
  for (let i = 0; i < await slots.count() && !found; i++) {
    await slots.nth(i).click();
    await page.locator(nflPanel('.card.nfl.selected')).waitFor();
    found = await page.locator(nflPanel('.autosub-bar button')).count() > 0;
    if (!found) await page.keyboard.press('Escape');
  }
  assert.ok(found, "a starter of this week's lineup can have an AutoSub");
  assert.match(await page.locator(nflPanel('.autosub-bar span')).textContent(), /^1\/1 avail$/);
  await page.screenshot({ path: `${OUT}nfl-autosub-bar.png` });
  await page.locator(nflPanel('.autosub-bar button')).click();
  await page.locator(nflPanel('.card.nfl[data-sub-pick]')).first().waitFor();
  assert.match(await page.locator(nflPanel('.rhead .hint')).first().textContent(), /^Pick an AutoSub for .+ · Esc to cancel$/);
  assert.equal(await page.locator(nflPanel('.card.nfl.selected')).count(), 1, 'the starter is marked');
  await page.screenshot({ path: `${OUT}nfl-autosub-pick.png` });
  const before = sleeper.mutations.length;
  await page.locator(nflPanel('.card.nfl[data-sub-pick]')).first().click();
  await page.locator(nflPanel('.notice.ok')).waitFor({ timeout: 30000 });
  assert.match(await page.locator(nflPanel('.notice.ok')).textContent(), /^AutoSub: .+ takes .+'s spot if they don't play$/);
  const set = sleeper.mutations.slice(before).filter((m) => /update_matchup_leg/.test(m.query));
  assert.equal(set.length, 1, 'one save');
  const subs = JSON.parse(set[0].variables.subs);
  assert.equal(Object.keys(subs).length, 1, 'one AutoSub');
  assert.match(set[0].query, new RegExp(`starters: \\[${mine.starters.map((id) => `"${id}"`).join(',')}\\]`), 'the lineup goes along unchanged');
  assert.deepEqual(sleeper.nflSubs, subs);
  assert.equal(await page.locator(nflPanel('[data-autosub-clear]')).count(), 1, "the starter's chip");
  assert.match(await page.locator(nflPanel('.autosub-chip:not(button)')).textContent(), /^AutoSub for /, "and the sub's");
  await page.screenshot({ path: `${OUT}nfl-autosub-set.png` });
  // The limit is one: with it used, only its own starter offers a sub.
  for (let i = 0; i < await slots.count(); i++) {
    await slots.nth(i).click();
    await page.locator(nflPanel('.card.nfl.selected')).waitFor();
    // The starter with the AutoSub can still change it; no one else can set one.
    const own = await page.locator(nflPanel('.card.nfl.selected [data-autosub-clear]')).count();
    assert.equal(await page.locator(nflPanel('.autosub-bar button')).count(), own, 'no more to set');
    await page.keyboard.press('Escape');
  }
  // The chip takes it off.
  await page.locator(nflPanel('[data-autosub-clear]')).click();
  await page.locator(nflPanel('.notice.ok')).filter({ hasText: /^AutoSub removed for / }).waitFor({ timeout: 30000 });
  assert.equal(sleeper.nflSubs, null);
  assert.equal(await page.locator(nflPanel('.autosub-chip')).count(), 0);
  await context.unroute('https://api.sleeper.app/v1/state/nfl');
  sleeper.nflLegs = false;
  sleeper.nflSubs = null;
  sleeper.me = null;
  documentBody = LOGGED_OUT;
});

test('NFL team tab: a healthy player stuck on IR gets a red banner, and swapping him with an IR-eligible player is the way out', async () => {
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  const mine = rosters.find((r) => r.owner_id === me.user_id);
  sleeper.me = me.user_id;
  // A healthy bench player on IR, which the league no longer allows.
  const all = await (await fetch('https://api.sleeper.app/v1/players/nfl')).json();
  const healthy = mine.players.find((id) => !mine.starters.includes(id) && !all[id]?.injury_status && all[id]?.status === 'Active');
  assert.ok(healthy, 'a healthy bench player to put on IR');
  sleeper.nflReserve[NFL_LEAGUE] = { [mine.roster_id]: [healthy] };
  // The way out needs an IR-eligible bench player to trade places with him, which the live
  // roster can't be counted on for: the mock's projections report one bench player as on IR
  // (a status every league allows there), with a row of his own if the week has none for him.
  // Everyone else is healthy: a Week 8 starter hurt since then could trade places with him too.
  const hurt = mine.players.find((id) => id !== healthy && !mine.starters.includes(id) && !(mine.taxi || []).includes(id));
  assert.ok(hurt, 'a bench player to report hurt');
  const injured = { ...Object.fromEntries(mine.players.map((id) => [id, null])), [hurt]: 'IR' };
  const projections = /api\.sleeper\.app\/projections\/nfl\/\d+\/\d+/;
  await context.route(projections, async (route) => {
    const res = await route.fetch();
    const rows = (await res.json()).map((r) => (String(r.player_id) in injured ? { ...r, player: { ...r.player, injury_status: injured[r.player_id] } } : r));
    if (!rows.some((r) => String(r.player_id) === hurt)) {
      const p = all[hurt];
      rows.push({ player_id: hurt, team: p.team, player: { first_name: p.first_name, last_name: p.last_name, position: p.position, fantasy_positions: p.fantasy_positions, team: p.team, injury_status: 'IR' }, stats: {} });
    }
    return route.fulfill({ response: res, json: rows });
  });
  // Week 8's games are all still to come, so no player is locked in his spot.
  sleeper.beforeTipoff = true;
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: '2026', season_type: 'regular', week: 7, display_week: 7, leg: 7 } }));
  documentBody = nflTeamTab({ wrapped: true, rosterId: mine.roster_id, round: 8, token: true, reserve: [healthy], injured });
  try {
    await page.goto(NFL_TEAM_URL);
    await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
    await page.locator(nflPanel('.week-nav [data-action="next"]')).click();
    await page.locator(nflPanel('.week-label b')).filter({ hasText: 'Week 8' }).waitFor();
    await page.locator(nflPanel('.ir-alert')).waitFor({ timeout: 30000 });
    assert.match(await page.locator(nflPanel('.ir-alert')).textContent(), /^You have 1 player no longer eligible in IR \(.+\)\. Please move them out of IR\.$/);
    assert.equal(await page.locator(nflPanel('.card.ir-bad')).count(), 1);
    assert.ok(await page.locator(nflPanel('.tools button.optimize[disabled]')).count(), 'Optimize lineup waits');
    await page.screenshot({ path: `${OUT}nfl-ir-blocked.png` });
    // Only the stuck player's badge moves; starters have nowhere to go.
    const spots = await page.locator(nflPanel('button.slot')).evaluateAll((els) => els.map((e) => e.dataset.spot));
    assert.ok(spots.includes(`r:${healthy}`), 'he can be picked');
    assert.ok(!spots.some((x) => x.startsWith('s:')), 'no starter moves while he is stuck');
    assert.ok(spots.every((x) => x.startsWith('b:') || x.startsWith('be:') || x === `r:${healthy}`), 'only bench spots trade with him');
    await page.locator(nflPanel('.card.ir-bad button.slot')).click();
    await page.locator(nflPanel('.card.nfl.target')).first().waitFor();
    assert.match(await page.locator(nflPanel('.rhead .hint')).first().textContent(), /Pick a player to swap with .+ · Esc to cancel/);
    await page.screenshot({ path: `${OUT}nfl-ir-blocked-pick.png` });
    // An IR-eligible bench player (or an open bench spot) trades places with him.
    const before = sleeper.mutations.length;
    await page.locator(nflPanel('.card.nfl.target button.slot')).first().click();
    await page.locator(nflPanel('.notice.ok')).waitFor({ timeout: 30000 });
    assert.equal(await page.locator(nflPanel('.ir-alert')).count(), 0, 'the banner goes once he is off IR');
    assert.deepEqual(sleeper.mutations.slice(before).map((m) => m.query.match(/mutation (\w+)/)[1]), ['roster_update_reserve']);
    assert.ok(!sleeper.nflReserve[NFL_LEAGUE][mine.roster_id].includes(healthy), 'off IR');
    await page.screenshot({ path: `${OUT}nfl-ir-blocked-done.png` });
    // Sleeper's own Team component, which Optimize reads, knows he's off IR too: no reload needed.
    await page.locator(nflPanel('.tools button.optimize:not([disabled])')).click();
    await page.locator(nflDialog('.os-row')).first().waitFor({ timeout: 5000 });
    await page.locator(nflPanel('.notice')).waitFor({ state: 'detached', timeout: 1000 });
    await page.screenshot({ path: `${OUT}nfl-ir-optimize.png` });
    await page.keyboard.press('Escape');
    await page.locator(nflDialog('.modal')).waitFor({ state: 'detached' });
    // Should the component ever still hold him on IR, Optimize says so instead of doing nothing.
    await page.evaluate((id) => { window.__nflTeam.memoizedProps.roster.reserve = [id]; }, healthy);
    await page.locator(nflPanel('.tools button.optimize')).click();
    await page.locator(nflDialog('.notice.error')).waitFor({ timeout: 5000 });
    assert.match(await page.locator(nflDialog('.notice.error')).textContent(), /^Optimize is off until .+ comes off IR/);
    assert.equal(await page.locator(nflDialog('.modal')).count(), 0);
    await page.screenshot({ path: `${OUT}nfl-ir-optimize-blocked.png` });
  } finally {
    delete sleeper.nflReserve[NFL_LEAGUE];
    sleeper.beforeTipoff = false;
    await context.unroute(projections);
    await context.unroute('https://api.sleeper.app/v1/state/nfl');
    sleeper.me = null;
    documentBody = LOGGED_OUT;
  }
});

test('NFL matchup tab: the League tab\'s card on top, the picker picks a matchup, rows slot by slot', async () => {
  await context.route('https://api.sleeper.app/v1/state/nfl', (route) => route.fulfill({ json: { season: '2026', season_type: 'regular', week: 7, display_week: 7, leg: 7 } }));
  documentBody = nflTeamTab({ wrapped: true });
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/matchup`);
  const head = page.locator(nflPanel('.lg-match.nfl-mu-head'));
  await head.waitFor({ timeout: 30000 });
  assert.equal(await head.locator('.mu-team').count(), 2, 'both teams, as on the League tab');
  assert.match(await head.locator('.mu-meta').first().textContent(), /\d+% WIN/);
  assert.equal(await page.locator(nflPanel('.mu-head')).count(), 1, 'no matchup against the median of its own');
  const league = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}`)).json();
  const slots = league.roster_positions.filter((p) => p !== 'BN');
  assert.ok(await page.locator(nflPanel('.mu-row')).count() >= slots.length);
  assert.equal(await page.locator(nflPanel('.mu-row')).first().locator('.mp.nfl').count(), 2);
  assert.ok(await page.locator(nflPanel('.mp.nfl .mp-game .stats')).count() > 0, 'a box score under each player who has played');
  assert.match(await page.locator(nflPanel('.mp.nfl .mp-game .sub')).first().textContent(), /^(Final [WLT] \d+-\d+ (vs|@) \w+|(vs|@) \w+ · .+|Bye)$/);
  await page.screenshot({ path: `${OUT}nfl-matchup.png` });
  // The picker lists matchups, both teams each.
  const pick = page.locator(nflPanel('.pair-pick'));
  await pick.locator('.tp-button').click();
  const options = pick.locator('.tp-menu [data-pick-roster]');
  assert.equal(await options.count(), league.settings.num_teams / 2);
  const [a, b] = (await options.nth(3).locator('.tp-name').allTextContents()).map((x) => x.trim());
  await options.nth(3).click();
  await head.locator('.mu-team.mine .team-name').filter({ hasText: a }).waitFor();
  assert.equal((await head.locator('.mu-team.theirs .team-name').textContent()).trim(), b);
  // A player's name opens Sleeper's player card, whoever's side they're on.
  const theirId = await page.locator(nflPanel('.mp.nfl.theirs .name button')).first().getAttribute('data-player');
  await page.locator(nflPanel('.mp.nfl.theirs .name button')).first().click();
  await page.waitForFunction(() => window.__nflModals.length === 1);
  assert.equal(await page.evaluate(() => window.__nflModals[0].playerId), theirId);
  // A team's name, owner or avatar opens it on the Team tab, as on NBA.
  await head.locator('.mu-team.theirs .team-name .team-link').click();
  await page.waitForURL(`**/leagues/${NFL_LEAGUE}/team`);
  await page.locator(nflPanel('.team-card .team-name')).filter({ hasText: b }).waitFor({ timeout: 30000 });
  documentBody = LOGGED_OUT;
  await context.unroute('https://api.sleeper.app/v1/state/nfl');
});

test('settings: the sidebar gear opens the extension\'s dialog, the NFL pages switch off and on, Sleeper\'s beta card is a row in it, account settings stay a button away', async () => {
  documentBody = nflTeamTab({ wrapped: true });
  await page.goto(`https://sleeper.com/leagues/${NFL_LEAGUE}/team`);
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  // Sleeper's gear, bottom left of its sidebar, with the click handler that goes to its account settings.
  const addGear = () => page.evaluate(() => {
    window.__account = 0;
    document.body.insertAdjacentHTML('beforeend', '<div class="footer small"><div class="profile-wrapper"><div class="nav-profile-item"><div class="settings-icon" style="position:fixed;left:8px;bottom:8px;width:30px;height:30px">G</div></div></div></div>');
    document.querySelector('.settings-icon').addEventListener('click', () => window.__account++);
  });
  await addGear();
  const dialog = (sel = '') => `#sleeper-settings .dialog ${sel}`;
  const nflSwitch = page.locator(dialog('[data-setting="nflUi"]'));
  // Without Sleeper's beta card, the dialog has no row for it.
  await page.locator('.settings-icon').click();
  await nflSwitch.waitFor();
  assert.equal(await page.locator(dialog('[data-action="beta"]')).count(), 0);
  await page.keyboard.press('Escape');
  // Sleeper's "Try the new beta" card: hidden in the sidebar, a row in the dialog that follows its link.
  await page.evaluate(() => {
    window.__beta = 0;
    document.body.insertAdjacentHTML('afterbegin', '<a class="nav-beta-fantasy-home-item" href="#beta"><span class="card-title">Try the new beta</span><span class="card-footer"><span class="convert">Switch</span></span></a>');
    document.querySelector('.nav-beta-fantasy-home-item').addEventListener('click', () => window.__beta++);
  });
  assert.equal(await page.locator('.nav-beta-fantasy-home-item').isVisible(), false, 'Sleeper\'s card is hidden');
  await page.locator('.settings-icon').click();
  await page.locator(dialog('[data-action="beta"]')).click();
  await page.locator('#sleeper-settings .dialog').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.__beta), 1, 'Sleeper\'s own link');
  assert.equal(new URL(page.url()).hash, '#beta');
  await page.locator('.settings-icon').click();
  await nflSwitch.waitFor();
  assert.equal(await page.evaluate(() => window.__account), 0, 'not Sleeper\'s account settings');
  assert.equal(await nflSwitch.isChecked(), true);
  await page.screenshot({ path: `${OUT}settings.png` });
  // Off: Sleeper's own tab is back, and it stays off after a reload.
  await nflSwitch.uncheck();
  await page.locator(nflPanel()).waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-snp-hide-nfl-tab'));
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), true, 'Sleeper\'s own Team tab');
  await page.reload();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('#sleeper-nfl-panel').count(), 0, 'remembered');
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), true);
  // On again: ours is back without a reload.
  await addGear();
  await page.locator('.settings-icon').click();
  await nflSwitch.check();
  await page.locator(nflPanel('.team-card')).waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.postdraft-panel > .scrollbar-container').isVisible(), false);
  // Escape closes it; the account button passes the click on to Sleeper.
  await page.keyboard.press('Escape');
  await page.locator('#sleeper-settings .dialog').waitFor({ state: 'detached' });
  await page.locator('.settings-icon').click();
  await page.locator(dialog('[data-action="account"]')).click();
  assert.equal(await page.evaluate(() => window.__account), 1, 'Sleeper\'s account settings');
  assert.equal(await page.locator('#sleeper-settings .dialog').count(), 0);
  documentBody = LOGGED_OUT;
});

test('NFL league tab: the week\'s matchups as the NBA League tab draws them, with Sleeper\'s own live numbers', async () => {
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  documentBody = nflLeagueTab({ you: { roster: rosters.find((r) => r.owner_id === me.user_id).roster_id, user: me.user_id } });
  await page.goto(NFL_LEAGUE_URL);
  const cards = page.locator('#sleeper-nfl-league .lg-match[data-nfl-matchup]');
  await cards.first().waitFor({ timeout: 30000 });
  assert.equal(await cards.count(), 2);
  assert.deepEqual(await page.locator('.league-matchup-row-item').evaluateAll((els) => els.map((el) => el.checkVisibility())), [false, false], 'Sleeper\'s own cards stay, hidden');
  // Nothing of Sleeper's list takes room under ours.
  const table = page.locator('#sleeper-nfl-standings .standings tbody tr');
  await table.first().waitFor({ timeout: 30000 });
  const gap = await page.evaluate(() => document.querySelector('#sleeper-nfl-standings').getBoundingClientRect().top - document.querySelector('#sleeper-nfl-league').getBoundingClientRect().bottom);
  assert.ok(gap < 24, `the standings follow the cards (${gap}px)`);
  assert.equal(await page.locator('.league-tab-standings').isVisible(), false, 'Sleeper\'s standings give way to ours');
  assert.ok(await table.count() > 0, 'a row a team');
  // Clinch marks on the avatars (live records, so whichever are earned), and a legend line for each kind shown.
  const clinch = await page.evaluate(() => {
    const root = document.querySelector('#sleeper-nfl-standings').shadowRoot;
    const kinds = (sel) => [...new Set([...root.querySelectorAll(sel)].map((el) => [...el.classList].find((c) => c !== 'clinch')))].sort();
    return { marks: kinds('.standings .st-face .clinch'), legend: kinds('.clinch-legend .clinch') };
  });
  assert.deepEqual(clinch.legend, clinch.marks);
  await page.locator('#sleeper-nfl-standings').screenshot({ path: `${OUT}nfl-standings.png` });
  // Yours first, framed; each side as Sleeper shows it: owner, team, score, win chance and bar, record, projection.
  const first = cards.first();
  assert.match(await first.getAttribute('class'), /\bown\b/);
  // Over the median now (13.00), so a medallion on the avatar.
  assert.match(await first.innerText(), /^M\s+@louhow\s+Lou Point Conversion\s+19\.40\s+90% WIN\s+8-4\s+122\.23\s+VS\s+@kalviar\s+Tank you, Jeremiah\s+6\.60\s+10% WIN\s+3-9\s+71\.77$/);
  assert.equal(await first.locator('.mu-team.mine .mu-bar span').evaluate((el) => el.style.width), '90%');
  // Above them, the league median of every card's numbers (Sleeper's "-" is no points yet: 0),
  // and a medallion on each team over it now: 20.12 and 19.40 of 20.12, 0, 19.40 and 6.60.
  assert.match(await page.locator('#sleeper-nfl-league .median-bar').innerText(), /^M\s+League Median: 13\.00\s+Proj 105\.3\d\s+Win an extra matchup/);
  assert.equal(await page.locator('#sleeper-nfl-league .mu-av .medal').count(), 2);
  // Sleeper's avatar; one the CDN doesn't have (as here) draws as the plain circle, never a broken image.
  await page.waitForFunction(() => !document.querySelector('#sleeper-nfl-league').shadowRoot.querySelector('img.avatar'));
  assert.equal(await first.locator('div.avatar').count(), 2);
  const read = await page.evaluate(() => {
    let out = null;
    const take = (e) => { out = JSON.parse(e.detail); };
    document.addEventListener('snp:nfl-league', take);
    document.dispatchEvent(new CustomEvent('snp:nfl-league-request'));
    document.removeEventListener('snp:nfl-league', take);
    return out.cards[1].sides.map((t) => t.avatar);
  });
  assert.deepEqual(read, ['https://sleepercdn.com/avatars/thumbs/a1', 'https://sleepercdn.com/avatars/thumbs/a2'], 'read off Sleeper\'s card');
  await page.screenshot({ path: `${OUT}nfl-league.png` });
  // Sleeper's numbers move during games; ours follow, in place: the card under the cursor
  // keeps its nodes, so a hover doesn't blink and a click in progress isn't lost.
  await first.hover();
  await page.evaluate(() => { window.__card = document.querySelector('#sleeper-nfl-league').shadowRoot.querySelector('.lg-match'); });
  await page.evaluate(() => { document.querySelectorAll('.league-matchup-row-item')[1].querySelector('.score').textContent = '25.90'; });
  await first.locator('.mu-team.mine .mu-pts').filter({ hasText: '25.90' }).waitFor();
  assert.ok(await page.evaluate(() => window.__card === document.querySelector('#sleeper-nfl-league').shadowRoot.querySelector('.lg-match')), 'the same card node');
  assert.ok(await page.evaluate(() => window.__card.matches(':hover')), 'still hovered');
  // A card opens its matchup in the extension's own dialog, laid out like the Matchup tab, not Sleeper's small modal.
  const dialog = (sel) => `#sleeper-nfl-matchup ${sel}`;
  await first.click();
  const head = page.locator(dialog('.dialog .lg-match.nfl-mu-head'));
  await head.waitFor({ timeout: 30000 });
  assert.equal(await head.locator('.mu-team').count(), 2);
  assert.match(await head.locator('.mu-team.mine .team-name').textContent(), /Lou Point/, 'the card clicked, yours on the left');
  assert.ok(await page.locator(dialog('.mu-row .mp.nfl')).count() >= 2, 'rows slot by slot');
  assert.match(await page.locator(dialog('.week-label b')).textContent(), /^Week 7$/, 'the week the League tab showed');
  const box = await page.locator(dialog('.dialog')).boundingBox();
  assert.ok(box.width >= 860 && box.width <= 900, `a full-size dialog (${box.width}px)`);
  await page.screenshot({ path: `${OUT}nfl-league-matchup.png` });
  await page.keyboard.press('Escape');
  await page.locator(dialog('.dialog')).waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => [window.__tabClicks, window.__nflOpened]), [[], []], 'no tab switch, no Sleeper modal');
  // The VS badge between the teams is part of the card.
  await first.locator('.vs').click();
  await head.waitFor({ timeout: 30000 });
  await page.locator(dialog('.backdrop')).click({ position: { x: 5, y: 5 } });
  await page.locator(dialog('.dialog')).waitFor({ state: 'detached' });
  // Without the ids in Sleeper's props (gone since 2026-10), the owner names on the card find
  // the rosters: yours stays first and still opens the dialog, yours on the left.
  await page.evaluate(() => {
    const row = document.querySelectorAll('.league-matchup-row-item')[1];
    delete row.__reactInternalInstance$test;
    row.querySelector('.score').textContent = '26.90'; // ours redraw on any change to Sleeper's
  });
  await first.locator('.mu-team.mine .mu-pts').filter({ hasText: '26.90' }).waitFor();
  assert.match(await first.getAttribute('class'), /\bown\b/, 'yours, by name');
  await first.click();
  await head.waitFor({ timeout: 30000 });
  assert.match(await head.locator('.mu-team.mine .team-name').textContent(), /Lou Point/);
  await page.locator(dialog('[data-action="close-modal"].close')).click();
  await page.locator(dialog('.dialog')).waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => [window.__tabClicks, window.__nflOpened]), [[], []]);
  // A card that resolves neither way opens Sleeper's own, as before (not known as yours, it falls to second).
  await page.evaluate(() => { document.querySelectorAll('.league-matchup-row-item')[1].querySelectorAll('.team-name').forEach((el, i) => { el.textContent = `@nobody${i}`; }); });
  await cards.nth(1).locator('.mu-who .sub').filter({ hasText: '@nobody0' }).waitFor();
  await cards.nth(1).click();
  assert.deepEqual(await page.evaluate(() => [window.__tabClicks, window.__nflOpened]), [[], [1]], 'Sleeper\'s second card');
  documentBody = LOGGED_OUT;
});

test('NFL league tab: a player in the matchup dialog opens Sleeper\'s player card, caught off Sleeper\'s matchup modal, which never stays', async () => {
  const users = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/users`)).json();
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/rosters`)).json();
  const me = users.find((u) => u.display_name === 'louhow');
  documentBody = nflLeagueTab({ you: { roster: rosters.find((r) => r.owner_id === me.user_id).roster_id, user: me.user_id }, modal: true });
  await page.goto(NFL_LEAGUE_URL);
  const cards = page.locator('#sleeper-nfl-league .lg-match[data-nfl-matchup]');
  await cards.first().waitFor({ timeout: 30000 });
  await cards.first().click();
  const name = page.locator('#sleeper-nfl-matchup .mu-row .mp.nfl .name button[data-player]').first();
  await name.waitFor({ timeout: 30000 });
  const id = await name.getAttribute('data-player');
  await name.click();
  await page.waitForFunction(() => window.__nflModals.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__nflModals[0]), { type: 'PlayerCard', playerId: id, ids: [id], known: true });
  assert.equal(await page.locator('.modal-item').count(), 0, 'Sleeper\'s matchup modal is closed again');
  assert.deepEqual(await page.evaluate(() => window.__nflOpened), [0], 'opened once, behind the scenes');
  // A second player: the card caught before, no second trip through Sleeper's modal.
  await page.locator('#sleeper-nfl-matchup .mu-row .mp.nfl .name button[data-player]').nth(1).click();
  await page.waitForFunction(() => window.__nflModals.length === 2);
  assert.deepEqual(await page.evaluate(() => window.__nflOpened), [0]);
  documentBody = LOGGED_OUT;
});

test('chopped league tab: your safe status, the chopping block and the graveyard, in place of Sleeper\'s standings', async () => {
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${CHOP_LEAGUE}/rosters`)).json();
  const alive = rosters.filter((r) => !r.settings?.eliminated);
  const dead = rosters.filter((r) => r.settings?.eliminated);
  sleeper.me = alive[0].owner_id;
  documentBody = chopLeagueTab();
  await page.goto(`https://sleeper.com/leagues/${CHOP_LEAGUE}/league`);
  const tab = (sel) => page.locator(`#sleeper-nfl-chop .chop-tab ${sel}`);
  await tab('.chop-row[data-open-team]').first().waitFor({ timeout: 30000 });
  // Every team still alive, once, worst first: one in the chop zone, up to three in danger, the rest safe.
  // The best team is always safe, so late in the season fewer are in danger, and the last one left is only safe.
  const chop = alive.length > 1 ? 1 : 0;
  const danger = Math.max(0, Math.min(3, alive.length - 2));
  assert.equal(await tab('.chop-row[data-open-team]').count(), alive.length);
  const zones = await tab('.chop-row[data-open-team]').evaluateAll((els) => els.map((el) => el.classList[1]));
  assert.deepEqual(zones, [...Array(chop).fill('chop'), ...Array(danger).fill('danger'), ...Array(alive.length - chop - danger).fill('safe')]);
  const ranks = await tab('.chop-row[data-open-team] .chop-rank').allTextContents();
  assert.deepEqual(ranks.map(Number), alive.map((_, i) => alive.length - i));
  assert.deepEqual(await tab('.chop-zone').allTextContents(), [...(chop ? ['Chop zone'] : []), ...(danger ? ['Danger'] : []), 'Safe']);
  // Each: safe chance, starters played, FAAB left, points and projection.
  for (const row of await tab('.chop-row[data-open-team]').all()) assert.match(await row.innerText(), /\d+%\s+\d+\/\d+\s+\$\d+\s+(–|\d+\.\d\d)\s+\d+\.\d\d$/);
  // Yours: rank among the teams alive, points per week, FAAB left and its safe chance; its row marked.
  assert.match(await tab('.chop-me').innerText(), new RegExp(`\\d+(st|nd|rd|th) of ${alive.length} · \\d+\\.\\d\\d avg fpts · \\$\\d+ faab[\\s\\S]*\\d+% safe`, 'i'));
  assert.equal(await tab('.chop-row.own').count(), 1);
  // The graveyard: every chopped team, latest first.
  const weeks = (await tab('.grave-row:not(.chop-cols) .chop-rank').allTextContents()).map(Number);
  assert.deepEqual(weeks, dead.map((r) => r.settings.eliminated).sort((a, b) => b - a));
  // Sleeper's standings hide; Recent Activity stays below.
  assert.equal(await page.locator('.league-tab-standings').isVisible(), false);
  assert.equal(await page.locator('.league-activity-card').isVisible(), true);
  await page.screenshot({ path: `${OUT}chop-league.png`, fullPage: true });
  documentBody = LOGGED_OUT;
});

test('chopped league tab: someone else\'s team opens in the compact view, even with Sleeper\'s own Team tab picked (it shows only yours)', async () => {
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${CHOP_LEAGUE}/rosters`)).json();
  sleeper.me = rosters.find((r) => !r.settings?.eliminated).owner_id;
  documentBody = chopLeagueTab();
  await page.goto(`https://sleeper.com/leagues/${CHOP_LEAGUE}/league`);
  // Read as the page loads, so it's set first.
  await page.evaluate(() => localStorage.setItem('snp:nfl-sleeper-view', '1'));
  await page.reload();
  const row = (sel) => page.locator(`#sleeper-nfl-chop .chop-tab ${sel}`);
  await row('.chop-row[data-open-team]').first().waitFor({ timeout: 30000 });
  // Yours keeps Sleeper's view; someone else's turns it off.
  await row('.chop-row.own').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('snp:nfl-sleeper-view')), '1');
  await row('.chop-row[data-open-team]:not(.own)').first().click();
  assert.equal(await page.evaluate(() => localStorage.getItem('snp:nfl-sleeper-view')), null);
  documentBody = LOGGED_OUT;
});

test('chopped league team tab: points per week, FAAB left and the safe chance in place of the 0-0 record', async () => {
  const rosters = await (await fetch(`https://api.sleeper.app/v1/league/${CHOP_LEAGUE}/rosters`)).json();
  sleeper.me = rosters.find((r) => !r.settings?.eliminated).owner_id;
  documentBody = nflTeamTab({ wrapped: true, token: true, league: CHOP_LEAGUE });
  await page.goto(`https://sleeper.com/leagues/${CHOP_LEAGUE}/team`);
  const card = page.locator(nflPanel('.team-card'));
  await card.waitFor({ timeout: 30000 });
  await card.locator('.chop-me-safe').waitFor({ timeout: 30000 });
  assert.match(await card.locator('.who').innerText(), /\n\d+\.\d\d avg fpts · \$\d+ faab\n\d+% safe$/i);
  assert.doesNotMatch(await card.innerText(), /0-0/);
  await card.screenshot({ path: `${OUT}chop-team-card.png` });
  documentBody = LOGGED_OUT;
});

// Sleeper's own NFL player card header, as its web bundle draws it (2026-10-26): the
// profile items, with the card component's props (sport, playerId, player) on a fiber above them.
const nflCard = (player, { playerId = '4892', width = 980 } = {}) => `<!doctype html><title>Sleeper</title>
<style>body { margin: 0; background: rgb(16, 33, 49); color: #fff; font-family: Lato, Arial, sans-serif; } .player-card-header { width: ${width}px; margin: 40px; background: #e8622c; border-radius: 12px; } .player-image-container { flex: 0 0 250px; }
  /* Sleeper's own rules for the header (its CSS bundle, 2026-10-26): its content scrolls sideways, and the info column grows with what's in it. */
  .player-card-header { min-height: 215px; flex: 0 0 215px; display: flex; flex-direction: column; position: relative; }
  .player-card-header .player-card-content-container { z-index: 1; display: flex; flex-direction: row; overflow-x: auto; }
  .player-card-header .player-info-container { flex-grow: 1; padding: 25px 26px 18px 0px; }
  .player-card-header .player-info-container .profile-items-container { display: flex; flex-direction: row; align-items: center; margin-top: 25px; }
  .player-card-header .player-info-container .profile-items-container .profile-item { text-align: center; }
  .player-card-header .player-info-container .profile-items-container .profile-item-divider { height: 36px; width: 1.5px; opacity: 0.5; background-color: #d8e2ed; margin: 0 12px; }
  .player-card-header .player-info-container .profile-items-container .profile-item-wrapper { display: flex; flex-direction: row; align-items: center; }
  .player-card-header .player-info-container .profile-item-label { font-size: 14px; font-weight: 800; opacity: 0.5; letter-spacing: 1.4px; color: #fff; margin-bottom: 9px; }
  .player-card-header .player-info-container .profile-item-value { font-size: 24px; font-weight: 800; opacity: 0.8; color: #fff; }
  .player-card-header .player-info-container .profile-item-unit { display: inline; font-size: 14px; opacity: 0.8; color: #fff; }
  .player-card-header .player-info-container .player-ranking-container { margin-top: 18px; }
  .player-card-header .player-info-container .player-ranking-container .player-ranking-row { display: flex; flex-direction: row; align-items: center; margin-top: 5px; }
  .player-card-header .player-info-container .player-ranking-container .player-ranking-row .rank-item { margin-right: 16px; display: flex; flex-direction: row; align-items: center; }
  .player-card-header .player-info-container .player-ranking-container .player-ranking-row .rank-item .rank-value { font-size: 22px; font-weight: 800; color: #fff; }
  .player-card-header .player-info-container .player-ranking-container .player-ranking-row .rank-item .rank-label { font-size: 10px; font-weight: 800; color: #a3bbd3; letter-spacing: 1px; padding-left: 3px; }</style>
<div class="modal" style="display: flex; flex-direction: column; height: 600px"><div class="player-card-header"><div class="player-card-content-container"><div class="player-image-container"></div><div class="player-info-container"><div class="profile-items-container">
${[['AGE', '31'], ['HEIGHT', '6\'1"'], ['WEIGHT', '215<div class="profile-item-unit"> lbs</div>'], ['EXP', '8'], ['COLLEGE', 'Oklahoma']].map(([label, value], i) => `<div class="profile-item-wrapper">${i ? '<div class="profile-item-divider"></div>' : ''}<div class="profile-item"><div class="profile-item-label">${label}</div><div class="profile-item-value">${value}</div></div></div>`).join('')}
</div><div class="player-ranking-container"><div class="profile-item-label">PLAYER RANKINGS</div><div class="player-ranking-row">
${[['#4', 'QB'], ['#7', 'OVERALL'], ['91%', 'ROSTERED'], ['57%', 'STARTED']].map(([value, label]) => `<div class="rank-item"><div class="rank-value">${value}</div><div class="rank-label">${label}</div></div>`).join('')}
</div></div></div></div></div><div class="game-logs" style="flex: 1; background: #233">GAME LOGS</div></div>
<script>
  document.querySelector('.player-ranking-container').__reactInternalInstance$test = { memoizedProps: { className: 'player-ranking-container' }, return: { memoizedProps: {}, return: { memoizedProps: { sport: 'nfl', playerId: '${playerId}', player: ${JSON.stringify(player)} } } } };
</script>`;

test('NFL player card: DRAFT and CONTRACT blocks under PLAYER RANKINGS, from ESPN, matched on the birth date', async () => {
  // Derrick Henry, without Sleeper's ESPN id: ESPN's search, accepted on the birthday.
  const henry = { first_name: 'Derrick', last_name: 'Henry', birth_date: '1994-01-04' };
  documentBody = nflCard(henry, { playerId: '3198', width: 1500 });
  await page.goto(NFL_TEAM_URL);
  const block = (kind) => page.locator(`.player-ranking-container > .snp-espn[data-kind="${kind}"]`);
  // Nothing moves when ESPN answers: the blocks keep their place and size, and so does the card around them.
  const places = () => page.evaluate(() => ['.player-card-header', '.snp-espn[data-kind="draft"] > .player-ranking-row', '.snp-espn[data-kind="contract"] > .player-ranking-row'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [s, b.x, b.y, b.width, b.height]; }));
  await block('contract').waitFor();
  const before = await places();
  for (const kind of ['draft', 'contract']) await block(kind).locator('.rank-label').waitFor({ timeout: 30000 });
  assert.deepEqual(await places(), before, 'the NFL card does not shift when ESPN answers');
  assert.deepEqual(await page.locator('.snp-espn > .profile-item-label').allTextContents(), ['DRAFT', 'CONTRACT']);
  // In the rankings' own style: the large value, the rest small beside it.
  assert.equal(await block('draft').locator('.rank-value').textContent(), 'Rd 2 · Pk 45');
  assert.equal(await block('draft').locator('.rank-label').textContent(), 'TEN · 2016');
  // His deal runs through the 2027 season: a free agent in 2028.
  assert.equal(await block('contract').locator('.rank-value').textContent(), 'FA 2028');
  assert.match(await block('contract').locator('.rank-label').textContent(), /^(\d YRS LEFT · )?\$[\d.]+M · SINCE 20\d\d$/);
  // As on the NBA card: the two side by side in a row of their own under the rankings, even on a wide card.
  const tops = await page.locator('.player-ranking-container > .profile-item-label, .player-ranking-container .snp-espn > .profile-item-label').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  assert.ok(tops[1] === tops[2] && tops[1] > tops[0], `draft and contract level, under the rankings: ${tops}`);
  // Inside what the card shows: its content scrolls sideways rather than grow, so nothing may need scrolling.
  const inside = () => page.evaluate(() => {
    const box = document.querySelector('.player-card-content-container');
    const right = Math.max(...[...document.querySelectorAll('.snp-espn > *')].map((el) => el.getBoundingClientRect().right));
    const bottom = Math.max(...[...document.querySelectorAll('.snp-espn > *')].map((el) => el.getBoundingClientRect().bottom));
    return box.scrollWidth <= box.clientWidth && right <= box.getBoundingClientRect().left + box.clientWidth - 26 + 0.5
      && bottom <= document.querySelector('.game-logs').getBoundingClientRect().top;
  });
  assert.ok(await inside(), 'inside the card');
  // Sleeper's AGE ... COLLEGE row is left as it was.
  assert.equal(await page.locator('.profile-items-container .profile-item-label').evaluateAll((els) => els.map((el) => el.textContent).join(' ')), 'AGE HEIGHT WEIGHT EXP COLLEGE');
  await page.locator('.player-card-header').screenshot({ path: `${OUT}nfl-card-espn.png` });
  // Narrower cards: still under the rankings side by side, then one under another when too narrow; always inside the card.
  for (const [width, layout] of [[980, 'snp-espn-below'], [700, 'snp-espn-stack']]) {
    documentBody = nflCard(henry, { playerId: '3198', width });
    await page.goto(NFL_TEAM_URL);
    await block('contract').locator('.rank-label').waitFor({ timeout: 30000 });
    await page.locator(`.player-ranking-container.${layout}`).waitFor();
    assert.ok(await inside(), `inside the ${width}px card`);
    await page.locator('.player-card-header').screenshot({ path: `${OUT}nfl-card-espn-${width}.png` });
  }
  // A birthday ESPN has for no Baker Mayfield: no draft and no contract, rather than a guess.
  documentBody = nflCard({ first_name: 'Baker', last_name: 'Mayfield', birth_date: '1990-01-01' }, { playerId: 'e2e-no-match' });
  await page.goto(NFL_TEAM_URL);
  for (const [kind, none] of [['draft', 'No draft found on ESPN'], ['contract', 'No contract found on ESPN']]) {
    const item = page.locator(`.snp-espn[data-kind="${kind}"][data-player="e2e-no-match"] .rank-item`);
    await item.locator('.rank-value').filter({ hasText: /\S/ }).waitFor({ timeout: 30000 });
    assert.equal(await item.locator('.rank-value').textContent(), '-');
    assert.equal(await item.getAttribute('title'), none);
  }
  documentBody = LOGGED_OUT;
});

// A trade in Sleeper's own NFL player card (its web bundle, 2026-11-05): the history item holds the
// transaction on a fiber above it, Sleeper's `.trade-detail` inside `.body-column`.
const nflTradeCard = `<!doctype html><title>Sleeper</title>
<style>body { margin: 0; background: rgb(16, 33, 49); color: #fff; font-family: Lato, Arial, sans-serif; } .panel { width: 620px; margin: 40px; padding: 16px; background: #233; }
  .transaction-history-trade { display: flex; gap: 12px; padding: 10px; font-size: 13px; background: rgba(255, 255, 255, 0.04); } .action-column { width: 80px; font-weight: 800; color: #f5c451; }</style>
<div class="panel"><div class="player-transaction-history"><div class="player-transaction-history-list-item"><div class="player-transaction-history-item"><div class="transaction-history-trade">
  <div class="action-column">Traded</div>
  <div class="body-column"><span class="team-name">badonkeyds</span> from <span class="team-name">PavScore</span>
    <div class="trade-detail"><div class="trade-detail-for-roster"><div class="trade-receive"><div class="trade-detail-item">S. Diggs</div></div><div class="trade-sent"><div class="trade-detail-item">2026 1st Rd</div></div></div></div></div>
  <div class="date-time">Sep 22 2026</div></div></div></div></div>
  <div class="matchup-player-row-container"><div class="row"></div></div></div>
<script>
  window.__opens = [];
  const season = String(new Date().getFullYear());
  const trade = document.querySelector('.transaction-history-trade');
  trade.__reactInternalInstance$test = { memoizedProps: {
    playerId: '2449', usersInLeagueArray: [{ user_id: 'a', display_name: 'badonkeyds' }, { user_id: 'b', display_name: 'PavScore' }],
    rostersInLeagueArray: [{ roster_id: 3, owner_id: 'a' }, { roster_id: 2, owner_id: 'b' }],
    transaction: { type: 'trade', transaction_id: 't1', league_id: '__LEAGUE__', roster_ids: [2, 3], adds: { 2449: 3, 3198: 3 },
      player_map: { 2449: { first_name: 'Stefon', last_name: 'Diggs', position: 'WR', team: 'NE' }, 3198: { first_name: 'Derrick', last_name: 'Henry', position: 'RB', team: 'BAL' } },
      draft_picks: ['2,__SEASON__,1,2,3'] } } };
  window.__tabs = [];
  // Sleeper's card component, above the history item: _onPressPlayer adds a tab.
  document.querySelector('.player-transaction-history-item').__reactInternalInstance$test = { memoizedProps: {}, return: { memoizedProps: {}, return: { memoizedProps: {}, stateNode: { _onPressPlayer: (id) => window.__tabs.push(id) } } } };
  const owner = { openModal: (card) => window.__opens.push(card.props.selectedPlayerId), playersMap: {} };
  document.querySelector('.matchup-player-row-container .row').__reactInternalInstance$test = { memoizedProps: { onClick: () => owner.openModal({ props: {} }) }, return: { memoizedProps: owner } };
</script>`;

test("NFL player card: a trade shows both sides, each player opens a card, and a traded pick shows the player it became", async () => {
  const season = String((await (await page.request.get(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}`)).json()).season);
  // The league's finished draft: roster 2's first-round slot (slot 5) picked pick 5 of round 1.
  await page.route(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/drafts`, (route) => route.fulfill({ json: [{ draft_id: 'e2e-draft', season, status: 'complete' }] }));
  await page.route('https://api.sleeper.app/v1/draft/e2e-draft', (route) => route.fulfill({ json: { draft_id: 'e2e-draft', slot_to_roster_id: { 5: 2, 6: 3 } } }));
  await page.route('https://api.sleeper.app/v1/draft/e2e-draft/picks', (route) => route.fulfill({ json: [
    { round: 1, draft_slot: 5, pick_no: 5, player_id: '9999', roster_id: 3, metadata: { first_name: 'Rookie', last_name: 'Receiver', position: 'WR', team: 'DAL' } },
  ] }));
  documentBody = nflTradeCard.replace('__LEAGUE__', NFL_LEAGUE).replace('__SEASON__', season);
  try {
    await page.goto(NFL_TEAM_URL);
    const box = page.locator('.snp-tradebox');
    await box.waitFor({ timeout: 30000 });
    assert.equal(await page.locator('.trade-detail').isVisible(), false, "Sleeper's own detail gives way");
    const sides = await page.locator('.snp-tradeside').allTextContents();
    assert.equal(sides.length, 2);
    assert.match(sides[0], /^PavScore got/);
    assert.deepEqual(await page.locator('.snp-tradeside', { hasText: 'badonkeyds got' }).locator('.snp-chip').allTextContents(), ['Stefon Diggs', 'Derrick Henry']);
    await page.locator('.snp-tradepick .snp-chip').waitFor({ timeout: 15000 });
    assert.match(await page.locator('.snp-tradepick').textContent(), /1st Rd ➔ Rookie Receiver1\.05/);
    await page.screenshot({ path: `${OUT}nfl-card-trade.png` });
    // The card's own player isn't a link; the others open their card.
    assert.equal(await page.locator('button.snp-chip', { hasText: 'Stefon Diggs' }).count(), 0);
    // A new tab in the open card, as Sleeper's own search adds one.
    await page.locator('button.snp-chip', { hasText: 'Derrick Henry' }).click();
    await page.waitForFunction(() => window.__tabs.includes('3198'));
    await page.locator('.snp-tradepick button.snp-chip').click();
    await page.waitForFunction(() => window.__tabs.includes('9999'));
    assert.equal(await page.evaluate(() => window.__opens.length), 0, 'no second card');
  } finally {
    await page.unroute(`https://api.sleeper.app/v1/league/${NFL_LEAGUE}/drafts`);
    await page.unroute('https://api.sleeper.app/v1/draft/e2e-draft');
    await page.unroute('https://api.sleeper.app/v1/draft/e2e-draft/picks');
    documentBody = LOGGED_OUT;
  }
});

test('NFL optimize lineup: an OPTIMIZE button beside WAIVER and TRADE proposes and saves through Sleeper', async () => {
  documentBody = nflTeamTab();
  await page.goto(NFL_TEAM_URL);
  const button = page.locator('.user-tab-menu .actions > #snp-optimize');
  await button.waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.user-tab-menu .actions > .btn-container').first().getAttribute('id'), 'snp-optimize', 'first, left of WAIVER');
  assert.equal(await button.locator('.btn-text').textContent(), 'OPTIMIZE');
  assert.equal(await page.locator('#sleeper-nba-panel').count(), 0, 'no NBA panel on an NFL league');
  await page.locator('.user-tab-menu').screenshot({ path: `${OUT}nfl-button.png` });

  await button.click();
  await page.locator(nflDialog('.os-row')).first().waitFor();
  assert.match(await page.locator(nflDialog('.op-sum')).textContent(), /51\.00\s*→\s*68\.00\s*\+17\.00/);
  // One row per slot, in lineup order, like the NBA dialog: who comes in leads, beside who they replace.
  assert.equal(await page.locator(nflDialog('.os-row')).count(), 5);
  const names = (sel) => page.locator(nflDialog(`.os-row.swap ${sel} .dp-name .name`)).allTextContents();
  // Alpha WR keeping WR with Gamma WR at FLEX adds up the same as swapping them, so nobody else moves.
  assert.deepEqual(await names('.os-p.in'), ['Gamma WR', 'Beta QB']);
  assert.deepEqual(await names('.os-p.out'), ['Beta RB', 'Beta WR']);
  // Questionable can start, flagged; Out and bye-week players don't; kicked-off players stay put.
  const questionable = page.locator(nflDialog('.os-row.swap.warning')).filter({ hasText: 'Beta QB' });
  assert.equal(await questionable.locator('.nfl-inj.watch').textContent(), 'Q');
  assert.match(await questionable.innerText(), /Questionable: check the news/);
  assert.match(await page.locator(nflDialog('.warn-banner')).textContent(), /Beta QB is Questionable/);
  const started = page.locator(nflDialog('.os-row.same')).filter({ hasText: 'Early RB' });
  assert.equal(await started.locator('.os-status').textContent(), 'Started');
  assert.equal(await page.locator(nflDialog('.os-row.same .os-act button')).count(), 0, 'slots that stay have no button');
  assert.equal(await page.locator(nflDialog('.lose-banner, [data-op-ack]')).count(), 0, 'no warnings to confirm');
  await page.locator(nflDialog('.how')).hover();
  assert.match(await page.locator(nflDialog('.how-tip')).innerText(), /^How it picks:\n1\. Every player gets a number: their projected points/);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}nfl-dialog.png` });
  assert.equal(await page.locator(nflDialog('[data-action="apply-lineup"]')).textContent(), 'Apply all');
  // Sleeper's own player card (a player's name opens it) opens in the page; the dialog steps behind it, then comes back.
  const onTop = () => page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id);
  assert.equal(await onTop(), 'sleeper-nfl-dialog');
  await page.evaluate(() => {
    const card = document.createElement('div');
    card.id = 'stand-in-card';
    card.innerHTML = '<div class="player-card-header"></div>';
    card.style.cssText = 'position: fixed; inset: 0; z-index: 100';
    document.body.append(card);
  });
  await page.waitForFunction(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id === 'stand-in-card');
  await page.evaluate(() => document.getElementById('stand-in-card').remove());
  await page.waitForFunction(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id === 'sleeper-nfl-dialog');

  // Cancel saves nothing.
  await page.locator(nflDialog('.op-foot button[data-action="close-modal"]')).click();
  await page.locator(nflDialog('.modal')).waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.__nflSaves.length), 0);

  // A refused save keeps the dialog open with Sleeper's error.
  await page.evaluate(() => { window.__nflFail = 'Player is locked'; });
  await button.click();
  await page.locator(nflDialog('[data-action="apply-lineup"]')).click();
  assert.match(await page.locator(nflDialog('.dialog-errors')).textContent(), /Player is locked/);
  await page.evaluate(() => { window.__nflFail = null; });

  // One row on its own: the FLEX swap, and the dialog stays open on what's left.
  const flex = page.locator(nflDialog('.os-row.swap')).filter({ has: page.locator('.os-p.in', { hasText: 'Gamma WR' }) });
  await flex.locator('button.os-apply').click();
  await flex.waitFor({ state: 'detached' });
  let saves = await page.evaluate(() => window.__nflSaves);
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[1], [NFL_LEAGUE, 4, 7, 7, ['qbA', 'rbPlayed', 'wrA', 'wrC', 'wrB']], "Sleeper's own updateMatchupLeg, in season, just that slot");
  assert.match(await page.locator(nflDialog('.op-done')).textContent(), /^Saved: Gamma WR to FLEX, Beta RB to bench$/);
  assert.equal(await page.locator(nflDialog('.os-row.swap')).count(), 1, 'the SUPER_FLEX change is left');
  await page.screenshot({ path: `${OUT}nfl-row-applied.png` });
  // Apply all saves the rest.
  await page.locator(nflDialog('[data-action="apply-lineup"]')).click();
  await page.locator(nflDialog('.modal')).waitFor({ state: 'detached' });
  assert.match(await page.locator(nflDialog('.notice.ok')).textContent(), /^Saved: Beta QB to SUPER_FLEX, Beta WR to bench$/);
  saves = await page.evaluate(() => window.__nflSaves);
  assert.equal(saves.length, 3);
  assert.deepEqual(saves[2], [NFL_LEAGUE, 4, 7, 7, ['qbA', 'rbPlayed', 'wrA', 'wrC', 'qbB']]);
  await page.screenshot({ path: `${OUT}nfl-saved.png` });

  // The saved lineup is the best one now; and the button is only for your own team.
  await button.click();
  assert.match(await page.locator(nflDialog('.dialog-body')).textContent(), /already your best lineup for week 7/);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__nflTeam.memoizedProps.isTeamOwner = false; });
  await button.waitFor({ state: 'detached' });
  documentBody = LOGGED_OUT;
});

// The Premier League panel (src/epl/) loads on every league page too, and waits for the sport the core publishes.
test('the Premier League panel never mounts on an NBA league page', async () => {
  documentBody = LOGGED_OUT;
  await page.addInitScript(() => {
    window.__eplMounted = false;
    new MutationObserver(() => {
      if (document.querySelector('#sleeper-epl-panel, #sleeper-epl-dialog')) window.__eplMounted = true;
    }).observe(document, { childList: true, subtree: true });
  });
  // A slow league call, so Sleeper's placeholder is up well before anyone knows the sport.
  const slow = async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return route.fallback();
  };
  await page.route(`https://api.sleeper.app/v1/league/${LEAGUE}`, slow);
  await page.goto(TEAM_URL);
  await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
  await page.unroute(`https://api.sleeper.app/v1/league/${LEAGUE}`, slow);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.snpLeagueSport), `${LEAGUE}:nba`);
  assert.equal(await page.evaluate(() => window.__eplMounted), false);
});

// Sleeper's league chat, reduced to a message's emoji reactions (inspected
// 2026-10-25): its markup and its own rules for them, a component that acts
// as Sleeper's does (every option in the row, the unused ones hidden until
// hovered; 300ms after hovering any emoji every option shows, with who picked
// it if anyone did, until 100ms after leaving it), and a chat that keeps
// itself pinned to the bottom whenever the component re-renders.
const chatPage = () => {
  const options = ['thumbs', 'laugh', 'fist', 'cry', 'shock', 'think', 'heart', 'fire', 'poop', 'eyes', 'angry', 'cap', 'clown', 'goat'];
  const emoji = (i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="9" fill="hsl(${i * 25},80%,60%)"/></svg>`)}`;
  const message = (who, text, reacted) => `<div class="comment-group"><div class="avatar"></div><div class="text-container"><div class="author">${who}</div><pre>${text}</pre>${reacted ? `<div class="comment-reactions-container"><div class="reaction-menu">${options.map((o, i) => `<div class="reaction ${reacted[o] ? 'reacted' : 'hide'}" data-o="${o}"><img src="${emoji(i)}"><div class="reaction-count">${reacted[o] || ''}</div></div>`).join('')}</div></div>` : ''}</div></div>`;
  return `<!doctype html><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(24, 28, 40); color: #fff; font-family: Lato, Arial, sans-serif; }
  .chat { position: absolute; left: 400px; top: 60px; width: 520px; height: 240px; overflow: hidden; background: rgba(58, 70, 91, 0.5); }
  .comment-group { display: flex; min-width: 0; overflow: hidden; padding: 12px 16px; }
  .comment-group > .avatar { flex: none; width: 40px; height: 40px; margin-right: 12px; border-radius: 50%; background: #456; }
  .text-container { flex: 1; }
  pre { margin: 6px 0 0; font: inherit; }
  /* Sleeper's own rules for the reaction row and its names popup. */
  .comment-group .text-container .comment-reactions-container { display: inline-block; }
  .comment-group .text-container .comment-reactions-container .reaction-menu { padding: 3px 0 !important; }
  .comment-group .text-container .comment-reactions-container .reaction-menu .reaction { height: 25px; position: relative; justify-content: flex-start; }
  .comment-group .text-container .comment-reactions-container .reaction-menu .reaction img { max-height: 20px; }
  .comment-group .text-container .comment-reactions-container .reaction-menu .reaction.reacted { background: none; }
  .comment-group .text-container .comment-reactions-container .reaction-menu .reaction .reaction-count { font-size: 10px; color: #aaa; padding-left: 2px; font-weight: bold; position: absolute; left: 18px; }
  .reaction-members { background: #333; width: 80px; padding: 0px 8px; color: #fff; font-size: 12px; position: relative; }
  .reaction-members .members { padding: 5px 0; max-height: 150px; overflow-y: auto; }
  .reaction-members .user { white-space: nowrap; text-overflow: ellipsis; max-width: 64px; padding: 3px 0; font-weight: bold; display: flex; }
  .reaction-members .user .avatar { flex: 0 0 15px; width: 15px; height: 15px; margin-right: 7px !important; border-radius: 50%; background: #789; }
  .reaction-members .arrow { position: absolute; left: 50%; transform: translateX(-50%) rotate(45deg); width: 6px; height: 6px; background: #333; bottom: -3px; }
  .reaction-menu { display: flex; flex-direction: row; flex-wrap: wrap; padding: 8px; max-width: 240px; }
  .reaction-menu .reaction { width: 40px; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 5px; cursor: pointer; transition: all 0.3s ease; }
  .reaction-menu .reaction img { max-height: 24px; transition: all 0.2s ease; }
  .reaction-menu .reaction:hover img { transform: scale(1.5); }
  .reaction-menu .reaction.hide { transform: scale(0); width: 0px !important; }
  .reaction-menu:hover .reaction.hide { transform: scale(1); width: 40px !important; }
  .reaction-menu .reaction-members-container { position: absolute; bottom: 30px; left: -38px; }
</style>
<div class="chat">
  ${message('badonkeyds', 'The fantasy bball gods prevail.', { laugh: 2 })}
  ${message('PavScore', 'Kate and I have been texting about it', { laugh: 3 })}
  ${message('OuiThePeople', 'Anyone wanna trade for Jalen Williams', { fire: 1 })}
</div>
<script>
  const chat = document.querySelector('.chat');
  const pin = () => { chat.scrollTop = chat.scrollHeight; };
  pin();
  window.__pins = 0;
  for (const menu of document.querySelectorAll('.reaction-menu')) {
    let open = null;
    let show = null;
    let close = null;
    const render = () => {
      for (const r of menu.children) {
        r.classList.toggle('hide', !r.classList.contains('reacted') && !open);
        r.querySelector('.reaction-members-container')?.remove();
        if (r.dataset.o === open && r.classList.contains('reacted')) r.insertAdjacentHTML('afterbegin', '<div class="reaction-members-container"><div class="reaction-members"><div class="members">'
          + ['badonkeyds', 'louhow', 'dmacncheese'].map((n) => '<div class="user"><span class="avatar"></span>' + n + '</div>').join('') + '</div><div class="arrow"></div></div></div>');
      }
      // Sleeper's chat stays pinned to its bottom as it re-renders.
      window.__pins++;
      pin();
    };
    for (const r of menu.children) {
      r.addEventListener('mouseover', () => {
        clearTimeout(show);
        clearTimeout(close);
        show = setTimeout(() => { open = r.dataset.o; render(); }, 300);
      });
      r.addEventListener('mouseout', () => {
        clearTimeout(show);
        clearTimeout(close);
        close = setTimeout(() => { open = null; render(); }, 100);
      });
    }
  }
</script>`;
};

// Sleeper's chat with a trade card (markup, rules and props from its bundle,
// 2026-11-01): the card holds the trade in its React props and opens a dialog when clicked.
const chatTradePage = (withProps) => `<!doctype html><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(24, 28, 40); color: #fff; font-family: Lato, Arial, sans-serif; }
  .chat { position: absolute; left: 100px; top: 20px; width: 480px; height: 420px; overflow-y: auto; background: rgba(58, 70, 91, 0.5); }
  .comment-group { display: flex; overflow: hidden; padding: 12px 16px; }
  .comment-group > .avatar { flex: none; width: 40px; height: 40px; border-radius: 50%; background: #456; }
  .content-container { flex: 1; min-width: 0; padding-left: 12px; }
  .trade-list-item { display: flex; flex: 1; min-height: 156px; max-height: 156px; flex-direction: column; border-radius: 16px; padding: 16px; box-sizing: border-box; cursor: pointer; background-color: rgba(58,70,91,0.2); position: relative; }
  .trade-list-item.is-chat { max-height: 220px; height: 220px; width: 300px; max-width: 300px; margin-top: 0; }
  .trade-list-item-attachment-wrapper { display: flex; flex: 1; flex-direction: column; border-radius: 16px; box-sizing: border-box; background-color: rgba(58,70,91,0.2); position: relative; max-height: 220px; height: 220px; width: 300px; max-width: 300px; margin-top: 18px; }
</style>
<div class="chat"><div class="comment-list">
  <div class="comment-group"><div class="avatar"></div><div class="content-container">
    <div class="trade-list-item-attachment-wrapper"><div class="trade-list-item is-chat">
      <div class="users-name">PavScore, tonipav</div><div class="assets-container">B. Strange</div><div class="view-button">VIEW</div>
    </div></div>
  </div></div>
  <div class="comment-group"><div class="avatar"></div><div class="content-container">solid trade</div></div>
</div></div>
<script>
  const card = document.querySelector('.trade-list-item');
  card.addEventListener('click', () => { window.__opened = (window.__opened || 0) + 1; });
  const chat = document.querySelector('.chat');
  chat.scrollTop = chat.scrollHeight;
  ${withProps ? `card.__reactFiber$test = { memoizedProps: {
    transaction: {
      transaction_id: '77', status: 'complete', roster_ids: [1, 2],
      adds: { 11: 1, 12: 1, 21: 2, 22: 2, 23: 2 }, drops: { 11: 2, 12: 2, 21: 1, 22: 1, 23: 1 },
      draft_picks: ['2,2027,1,1,2'], waiver_budget: ['1,2,15'],
      player_map: {
        11: { first_name: 'Ladd', last_name: 'McConkey', position: 'WR', team: 'LAC', sport: 'nfl' },
        12: { first_name: 'Brenton', last_name: 'Strange', position: 'TE', team: 'JAX', sport: 'nfl' },
        21: { first_name: 'Kyle', last_name: 'Monangai', position: 'RB', team: 'CHI', sport: 'nfl' },
        22: { first_name: 'Alvin', last_name: 'Kamara', position: 'RB', team: 'NO', sport: 'nfl' },
        23: { first_name: 'George', last_name: 'Kittle', position: 'TE', team: 'SF', sport: 'nfl' },
      },
    },
    rostersInLeagueMap: { 1: { owner_id: 'a' }, 2: { owner_id: 'b' } },
    usersInLeagueMap: { a: { display_name: 'PavScore' }, b: { display_name: 'tonipav' } },
  }, return: null };` : ''}
  // Sleeper renders the card after the page loads, as the chat comes in.
  setTimeout(() => document.querySelector('.comment-group').append(document.createElement('span')), 50);
</script>`;

test('chat: a trade is written out in its card, every player of both teams, a click still opens Sleeper\'s dialog, and the chat stays at its latest', async () => {
  documentBody = chatTradePage(true);
  await page.goto('https://sleeper.com/settings', { waitUntil: 'domcontentloaded' });
  await page.locator('.snp-trade .snp-tr-side').first().waitFor();
  assert.deepEqual(await page.locator('.snp-tr-team').allTextContents(), ['@PavScore', '@tonipav']);
  assert.deepEqual(await page.locator('.snp-tr-name').allTextContents(), ['L. McConkey', 'B. Strange', '2027 1st', 'K. Monangai', 'A. Kamara', 'G. Kittle', '$15']);
  assert.equal(await page.locator('.view-button').isVisible(), false, 'Sleeper\'s card is hidden');
  const fit = await page.evaluate(() => {
    const chat = document.querySelector('.chat');
    const body = document.querySelector('.snp-tr-body').getBoundingClientRect();
    const assets = [...document.querySelectorAll('.snp-tr-asset')].map((a) => a.getBoundingClientRect());
    return {
      inside: body.right <= chat.getBoundingClientRect().right,
      noScrollX: chat.scrollWidth <= chat.clientWidth,
      latest: chat.scrollHeight - chat.scrollTop - chat.clientHeight < 2,
      twoAcross: assets[0].top === assets[1].top,
    };
  });
  assert.deepEqual(fit, { inside: true, noScrollX: true, latest: true, twoAcross: true });
  await page.screenshot({ path: `${OUT}chat-trade.png`, clip: { x: 90, y: 10, width: 500, height: 440 } });
  await page.locator('.snp-tr-name').nth(2).click();
  assert.equal(await page.evaluate(() => window.__opened), 1, 'a pick opens the dialog');
  await page.locator('.snp-tr-name').first().click();
  assert.equal(await page.evaluate(() => window.__opened), 1, 'a player opens a card, not the dialog');
  documentBody = LOGGED_OUT;
});

test('chat: without the trade in its props, Sleeper\'s own card stays', async () => {
  documentBody = chatTradePage(false);
  await page.goto('https://sleeper.com/settings', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.view-button').isVisible(), true);
  assert.equal(await page.locator('.snp-trade').count(), 0);
  documentBody = LOGGED_OUT;
});

// A trade Sleeper hasn't loaded (from its bundle, 2026-11-01): no card, a block of
// rows per team from the message's own data, beside a free agent move drawn alike.
const chatRowsPage = () => `<!doctype html><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(24, 28, 40); color: #fff; font-family: Lato, Arial, sans-serif; }
  .chat { position: absolute; left: 100px; top: 20px; width: 480px; height: 420px; overflow-y: auto; background: rgba(58, 70, 91, 0.5); }
  .comment-group { display: flex; overflow: hidden; padding: 12px 16px; }
  .content-container { flex: 1; min-width: 0; padding-left: 12px; }
</style>
<div class="chat"><div class="comment-list">
  <div class="comment-group"><div class="content-container"><div class="host trade">
    <div>A trade has been completed.</div>
    <div class="embed-league-transaction"><div class="header-text">PavScore's Roster</div></div>
    <div class="embed-league-transaction"><div class="header-text">tonipav's Roster</div></div>
  </div></div></div>
  <div class="comment-group"><div class="content-container"><div class="host move">
    <div class="embed-league-transaction"><div class="header-text">tonipav made a free agent move.</div></div>
  </div></div></div>
</div></div>
<script>
  const ladd = { player_id: '11', first_name: 'Ladd', last_name: 'McConkey', position: 'WR', team: 'LAC', sport: 'nfl' };
  const alvin = { player_id: '22', first_name: 'Alvin', last_name: 'Kamara', position: 'RB', team: 'NO', sport: 'nfl' };
  const owner = (type, byRoster) => ({ memoizedProps: { children: [] }, return: { memoizedProps: { transactionId: type + '-1', comment: { text: 'A trade has been completed.' }, data: [{ type, transactions_by_roster: byRoster }], rostersInLeague: [{ roster_id: 3, owner_id: 'c' }], usersInLeague: [{ user_id: 'c', display_name: 'marion' }] }, return: null } });
  document.querySelector('.host.trade').__reactFiber$test = owner('trade', {
    1: { user: { display_name: 'PavScore' }, adds: [ladd], drops: [alvin], added_picks: [{ roster_id: 3, season: '2027', round: 1, owner_id: 1, previous_owner_id: 2 }], dropped_picks: [], added_budget: [], dropped_budget: [{ sender: 1, receiver: 2, amount: 15 }] },
    2: { user: { display_name: 'tonipav' }, adds: [alvin], drops: [ladd], added_picks: [], dropped_picks: [{ roster_id: 3, season: '2027', round: 1, owner_id: 1, previous_owner_id: 2 }], added_budget: [{ sender: 1, receiver: 2, amount: 15 }], dropped_budget: [] },
  });
  document.querySelector('.host.move').__reactFiber$test = owner('free_agent', { 2: { user: { display_name: 'tonipav' }, adds: [ladd] } });
  setTimeout(() => document.querySelector('.comment-group').append(document.createElement('span')), 50);
</script>`;

test('chat: a trade Sleeper has no card for is written out from its rows, with no +/− lists of the traded players, and other moves stay', async () => {
  documentBody = chatRowsPage();
  await page.goto('https://sleeper.com/settings', { waitUntil: 'domcontentloaded' });
  await page.locator('.snp-trade .snp-tr-side').first().waitFor();
  assert.deepEqual(await page.locator('.snp-tr-title').allTextContents(), ['A trade has been completed.']);
  assert.deepEqual(await page.locator('.snp-tr-team').allTextContents(), ['@PavScore', '@tonipav']);
  assert.deepEqual(await page.locator('.snp-tr-name').allTextContents(), ['L. McConkey', '2027 1st', 'A. Kamara', '$15']);
  assert.deepEqual(await page.locator('.snp-tr-sub').allTextContents(), ['WR - LAC', 'via marion', 'RB - NO', 'FAAB']);
  assert.equal(await page.locator('.snp-tr-sign.drop').count(), 0, 'a traded player is only listed under who gets them');
  assert.equal(await page.locator('.host.trade .embed-league-transaction').first().isVisible(), false, "Sleeper's rows are hidden");
  assert.equal(await page.locator('.host.move .embed-league-transaction').isVisible(), true, 'a free agent move stays');
  assert.equal(await page.locator('.host.move .snp-trade').count(), 0);
  await page.screenshot({ path: `${OUT}chat-trade-rows.png`, clip: { x: 90, y: 10, width: 500, height: 300 } });
  // A click anywhere in it opens the trade in a dialog; a player there asks for their card and the dialog gives way.
  await page.evaluate(() => document.addEventListener('snp:nfl-player-card', (e) => { window.__card = JSON.parse(e.detail).playerId; }));
  await page.locator('.snp-tr-title').click();
  const dialog = page.locator('#sleeper-chat-trade .dialog');
  await dialog.waitFor();
  assert.deepEqual(await dialog.locator('.snp-tr-team').allTextContents(), ['@PavScore', '@tonipav']);
  await page.screenshot({ path: `${OUT}chat-trade-dialog.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#sleeper-chat-trade').count(), 0, 'Escape closes it');
  await page.locator('.snp-tr-body').click();
  await dialog.waitFor();
  await dialog.locator('.snp-tr-name').first().click();
  assert.equal(await page.locator('#sleeper-chat-trade').count(), 0);
  assert.equal(await page.evaluate(() => window.__card), '11');
  documentBody = LOGGED_OUT;
});


test('chat: hovering an emoji reaction opens its rows below, in place, moves nothing, never flickers, and the names popup shows whole', async () => {
  documentBody = chatPage();
  // A reacted emoji's place, the chat's scroll, and the names popup, as seen.
  const look = () => page.evaluate(() => {
    const emoji = document.querySelectorAll('.reaction.reacted')[1].getBoundingClientRect();
    const box = document.querySelector('.reaction-members-container .reaction-members')?.getBoundingClientRect();
    const users = [...document.querySelectorAll('.reaction-members .user')];
    const group = document.querySelectorAll('.comment-group')[1].getBoundingClientRect();
    // The popup's top edge is what the message clipped.
    const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + 4);
    return {
      emoji: [Math.round(emoji.x), Math.round(emoji.y)],
      scroll: document.querySelector('.chat').scrollTop,
      group: Math.round(group.height),
      popup: box ? { whole: Boolean(top?.closest('.reaction-members')), cut: users.some((u) => u.scrollWidth > u.clientWidth + 1 || u.getBoundingClientRect().right > box.right) } : null,
    };
  });
  // Hovers the emoji, then hovers it again where it is now, as you would.
  const hoverTwice = async () => {
    await page.goto(`https://sleeper.com/leagues/${LEAGUE}/league`);
    await page.locator('.reaction.reacted').nth(1).waitFor();
    const before = await look();
    await page.mouse.move(before.emoji[0] + 10, before.emoji[1] + 12);
    await page.waitForTimeout(450);
    const hovered = await look();
    await page.mouse.move(hovered.emoji[0] + 10, hovered.emoji[1] + 12);
    await page.waitForTimeout(700);
    return { before, hovered, named: await look() };
  };

  // Sleeper's own behavior, the extension's fix switched off (its <html> switch kept off on this page): both shifts, and the names cut off.
  await page.addInitScript(() => new MutationObserver(() => document.documentElement?.removeAttribute('data-snp-chat')).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-snp-chat'] }));
  const sleeper = await hoverTwice();
  assert.notDeepEqual(sleeper.hovered.emoji, sleeper.before.emoji, 'Sleeper: the emoji moves away as the row opens');
  assert.ok(sleeper.hovered.group > sleeper.before.group, 'Sleeper: the message grows');
  assert.notEqual(sleeper.named.scroll, sleeper.before.scroll, 'Sleeper: the chat scrolls, pinned to its bottom as the row re-renders');
  assert.ok(!sleeper.named.popup.whole || sleeper.named.popup.cut, 'Sleeper: the names are cut off');

  // With the extension: nothing moves, and the names show whole.
  await page.close();
  page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  const fixed = await hoverTwice();
  assert.deepEqual(fixed.hovered.emoji, fixed.before.emoji, 'the emoji stays under the cursor');
  assert.equal(fixed.hovered.group, fixed.before.group, 'the message keeps its height');
  assert.deepEqual(fixed.named.emoji, fixed.before.emoji);
  assert.equal(fixed.named.scroll, fixed.before.scroll, 'the chat never scrolls');
  assert.deepEqual(fixed.named.popup, { whole: true, cut: false }, 'every name shows, whole');
  // Every option to pick from: the picked emoji's row where it was, the rest in rows below, clear of the message's text.
  const rows = () => page.evaluate((i) => {
    const group = document.querySelectorAll('.comment-group')[i];
    const menu = group.querySelector('.reaction-menu').getBoundingClientRect();
    const options = [...group.querySelectorAll('.reaction')].map((el) => el.getBoundingClientRect());
    const picked = group.querySelector('.reaction.reacted').getBoundingClientRect();
    const chat = document.querySelector('.chat').getBoundingClientRect();
    return {
      options: options.filter((o) => o.width === 40).length,
      tops: [...new Set(options.map((o) => Math.round(o.top - picked.top)))].sort((x, y) => x - y),
      clear: Math.round(menu.top) >= Math.round(group.querySelector('pre').getBoundingClientRect().bottom),
      inChat: menu.top >= chat.top && menu.bottom <= chat.bottom,
    };
  }, 1);
  assert.deepEqual(await rows(), { options: 14, tops: [0, 25, 50], clear: true, inChat: true });
  await page.screenshot({ path: `${OUT}chat-reactions.png`, clip: { x: 380, y: 40, width: 560, height: 400 } });
  // Leaving closes it, back to how it was.
  await page.mouse.move(10, 10);
  await page.waitForTimeout(400);
  assert.deepEqual((await look()).emoji, fixed.before.emoji);
  assert.equal(await page.locator('.reaction-members-container').count(), 0);

  // Resting on an emoji nobody picked (Sleeper shows every option, with no names),
  // then just below the open rows: it closes once and stays closed, never flickering.
  await page.mouse.move(fixed.before.emoji[0] + 10, fixed.before.emoji[1] + 12);
  await page.waitForTimeout(300);
  const unused = await page.locator('.comment-group').nth(1).locator('.reaction').nth(4).boundingBox();
  await page.mouse.move(unused.x + 20, unused.y + 12);
  await page.waitForTimeout(1000);
  const open = await page.locator('.comment-group').nth(1).locator('.reaction-menu').boundingBox();
  // Every frame: the message's height and the chat's scroll.
  await page.evaluate(() => {
    const group = document.querySelectorAll('.comment-group')[1];
    window.__frames = new Set();
    const tick = () => {
      window.__frames.add(`${Math.round(group.getBoundingClientRect().height)}/${document.querySelector('.chat').scrollTop}`);
      if (!window.__stop) requestAnimationFrame(tick);
    };
    tick();
  });
  await page.mouse.move(unused.x + 20, open.y + open.height + 2);
  await page.waitForTimeout(1500);
  const frames = await page.evaluate(() => { window.__stop = true; return [...window.__frames]; });
  assert.deepEqual(frames, [`${fixed.before.group}/${fixed.before.scroll}`], 'the message never grows and the chat never scrolls');
  assert.deepEqual((await look()).emoji, fixed.before.emoji, 'and where it was');
  assert.equal((await look()).scroll, fixed.before.scroll);

  // The chat's last message has no room below it: its rows still go below, out over what's under the chat.
  await page.mouse.move(10, 10);
  await page.waitForTimeout(400);
  const last = await page.locator('.reaction.reacted').nth(2).boundingBox();
  await page.mouse.move(last.x + 10, last.y + 12);
  await page.waitForTimeout(450);
  const out = await page.evaluate(() => {
    const group = document.querySelectorAll('.comment-group')[2];
    const menu = group.querySelector('.reaction-menu').getBoundingClientRect();
    const chat = document.querySelector('.chat').getBoundingClientRect();
    const picked = group.querySelector('.reaction.reacted').getBoundingClientRect();
    // What's drawn at the last row's middle, past the chat's bottom: the row itself, not clipped.
    const lastRow = document.elementFromPoint(menu.left + 30, menu.bottom - 14);
    return { below: Math.round(menu.top) === Math.round(picked.top) - 3, pastChat: menu.bottom > chat.bottom, shown: Boolean(lastRow?.closest('.reaction-menu')), rows: Math.round(menu.height) };
  });
  assert.deepEqual(out, { below: true, pastChat: true, shown: true, rows: 81 }, 'all three rows, below, shown past the chat');
  assert.deepEqual(await page.locator('.reaction.reacted').nth(2).boundingBox(), last, 'the picked emoji stays under the cursor');
  await page.screenshot({ path: `${OUT}chat-reactions-last.png`, clip: { x: 380, y: 40, width: 560, height: 400 } });
  documentBody = LOGGED_OUT;
});

// Sleeper's chat in its drop zone (markup and drop handler from its bundle,
// 2026-11-10): a dropped file goes to its preview, which uploads it.
const chatPastePage = () => `<!doctype html><title>Sleeper</title>
<div class="drag-drop-container"><div class="upload-area-overlay"></div>
  <div class="chat-panel"><textarea class="chat-input"></textarea></div>
</div>
<textarea class="elsewhere"></textarea>
<script>
  window.__dropped = [];
  document.querySelector('.upload-area-overlay').addEventListener('drop', (e) => {
    e.preventDefault();
    window.__dropped.push([...e.dataTransfer.files].map((f) => f.name + ':' + f.type + ':' + f.size));
  });
  window.__paste = (sel, withText) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' }));
    if (withText) dt.setData('text/plain', 'A1');
    const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
    document.querySelector(sel).dispatchEvent(e);
    return e.defaultPrevented;
  };
</script>`;

test('chat: an image pasted into the chat goes to Sleeper\'s drop zone; text pastes and pastes outside the chat are left alone', async () => {
  documentBody = chatPastePage();
  await page.goto('https://sleeper.com/settings', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-snp-chat'));
  assert.equal(await page.evaluate(() => window.__paste('.chat-input', false)), true);
  assert.deepEqual(await page.evaluate(() => window.__dropped), [['image.png:image/png:4']]);
  assert.equal(await page.evaluate(() => window.__paste('.chat-input', true)), false, 'an image with text stays a text paste');
  assert.equal(await page.evaluate(() => window.__paste('.elsewhere', false)), false, 'outside a chat nothing changes');
  assert.equal((await page.evaluate(() => window.__dropped)).length, 1);
  documentBody = LOGGED_OUT;
});

// Sleeper's My Waivers dialog (its markup and rules from its bundle, 2026-11-04):
// `n` pending claims, each an add and a drop with the clear time and bid.
const claimsPage = (n) => {
  const avatar = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><circle cx="18" cy="18" r="18" fill="#8a6"/></svg>')}`;
  const adds = [['D. Singletary', 'RB - NYG', 9], ['D. Sampson', 'RB - CLE', 3], ['O. Hampton', 'RB - LAC', 2]];
  const drops = [['X. Worthy', 'WR - KC'], ['B. Young', 'QB - CAR']];
  const claim = (i) => {
    const [name, pos, bid] = adds[i % adds.length];
    const [dname, dpos] = drops[i % drops.length];
    return `<div class="trans-item"><i class="fa fa-bars"></i><div class="trans-item-wrapper"><div class="league-activity-item"><div class="league-transaction-item-waiver-container"><div class="league-transaction-item-waiver">
      <div class="meta"><div class="team-owner-with-description" style="cursor: pointer;"><div class="avatar-container"><div class="avatar" style="background-image: url(&quot;${avatar}&quot;); width: 36px; height: 36px; flex: 0 0 36px; background-size: contain; position: relative;"></div></div><div class="meta"><p class="name">badonkeyds</p><p class="description">Nov 3rd, 6:25 am</p></div></div></div>
      <div class="transactions">
        <div class="add-player" style="cursor: pointer;"><div class="action-label"><i class="fa fa-plus"></i></div><div class="name">${name} </div><div class="position">${pos}</div><div class="clear"><div class="waiver-clear"><div class="clear-day">Wed</div><div class="clear-time">2:05 am CST</div><div class="bid">$${bid}</div></div><div class="bid"><div class="status-text" style="margin-left: 2px;"> $${bid} </div></div></div></div>
        <div class="drop-player" style="cursor: pointer;"><div class="action-label"><i class="fa fa-minus"></i></div><div class="name">${dname} </div><div class="position">${dpos}</div><div></div></div>
      </div></div></div></div></div>
      <div class="action-btns"><div><i class="fa fa-gear"></i>Edit</div></div><div class="action-btns"><div><i class="fa fa-trash"></i>Cancel</div></div></div>`;
  };
  return `<!doctype html><meta charset="utf-8"><title>Sleeper</title>
<style>
  body { margin: 0; background: rgb(16,33,49); font-family: Arial, sans-serif; font-size: 13px; color: #fff; }
  p { margin: 0; }
  .fa-bars::before { content: '☰'; } .fa-plus::before { content: '+'; } .fa-minus::before { content: '−'; } .fa-gear::before { content: '⚙'; } .fa-trash::before { content: '🗑'; }
  .modal { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.5); }
  .waivers-panel { width: 700px; min-width: 560px !important; box-shadow: 1px 1px 15px #18202f; border-radius: 10px; max-height: 80vh; overflow: auto; background: #283245; color: #fff; }
  .channel-settings .channel-settings-header { display: flex; padding: 20px 25px; align-items: center; flex: 0 0 24px; }
  .channel-settings .channel-settings-header > .meta { flex-grow: 1; }
  .channel-settings .channel-settings-header .title { font-weight: bold; font-size: 16px; }
  .channel-settings .channel-settings-header .description { margin-top: 5px; font-size: 12px; color: #a3bbd3; }
  .waivers-panel .channel-settings-header { flex: 0 0 46px; }
  .waivers-panel .channel-settings-header .description { line-height: 1.3; }
  .waivers-panel .waiver-channel-settings-body { padding: 0 15px; }
  .waivers-panel .fa-bars { padding-right: 20px; font-size: 20px; color: #ccc; align-self: center; }
  .waivers-panel .trans-item { padding: 15px 0; display: flex; border-bottom: 1px solid #3a465b; cursor: move; }
  .waivers-panel .trans-item .transactions { width: 290px; flex: 0 0 290px; }
  .waivers-panel .trans-item .trans-item-wrapper { flex-grow: 1; }
  .waivers-panel .trans-item .action-btns { flex: 0 0 auto; margin-left: 12px; color: #58a7ff; cursor: pointer; font-size: 13px; align-self: center; }
  .waivers-panel .trans-item .action-btns i { padding-right: 4px; }
  .waivers-panel .no-trades { padding: 40px 10px 80px; font-size: 14px; color: #999; }
  .league-transaction-item-waiver-container { position: relative; display: flex; flex-direction: column; padding-bottom: 16px; border-bottom: 1px solid rgba(163,187,211,0.05); }
  .league-transaction-item-waiver-container .clear { position: absolute; top: 24px; right: 4px; display: flex; flex-direction: row; border-radius: 16px; padding: 4px 4px 4px 8px; background-color: #a3bbd3; align-items: center; justify-content: center; font-size: 10px; font-weight: 600; }
  .league-transaction-item-waiver-container .waiver-clear .clear-time { font-weight: normal; }
  .league-transaction-item-waiver-container .waiver-clear .bid { font-weight: bold; }
  .league-transaction-item-waiver-container .fa-plus { color: #00ceb8; font-size: 14px; }
  .league-transaction-item-waiver-container .fa-minus { color: #ff2a6d; font-size: 14px; }
  .league-transaction-item-waiver-container .status-text { font-size: 10px; color: #022047; padding: 2px 6px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver { position: relative; font-size: 13px; display: flex; flex-direction: row; padding-top: 16px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .meta .team-owner-with-description { padding-top: 8px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .meta .team-owner-with-description .meta .name { font-size: 16px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .transactions { display: flex; flex-direction: column; margin-left: 32px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .action-label { margin-right: 10px; text-transform: uppercase; width: 15px; font-size: 10px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .add-player { display: flex; flex-direction: row; align-items: center; color: #fff; margin-top: 8px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .name { overflow: hidden; font-weight: 600; font-size: 12px; line-height: 16px; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .drop-player { color: #fff; margin-top: 8px; display: flex; flex-direction: row; align-items: center; }
  .league-transaction-item-waiver-container .league-transaction-item-waiver .position { color: #a3bbd3; font-weight: normal; font-size: 10px; margin-left: 4px; }
  .team-owner-with-description { display: flex; align-items: center; }
  .team-owner-with-description .avatar-container { margin-right: 10px; }
  .team-owner-with-description > .meta > .name { font-weight: bold; color: #fff; font-size: 12px; position: relative; }
  .team-owner-with-description > .meta > .description { font-size: 11px; color: #aaa; margin-top: 3px; margin-bottom: 1px; }
</style>
<div class="modal"><div class="waivers-panel channel-settings">
  <div class="channel-settings-header"><div class="meta"><div class="title">My Waivers</div><div class="description">The waiver priorities are based on the bid amount.  You can only update the waivers with the same bid amount by dragging your claims up and down.</div></div></div>
  <div class="waiver-channel-settings-body"><div class="validation"></div><div><div class="sortable-section"><div>${Array.from({ length: n }, (_, i) => claim(i)).join('')}</div></div></div></div>
  <div class="channel-settings-header"><div class="meta"><div class="title">My Trades</div></div></div>
  <div class="waiver-channel-settings-body"><div class="trade-content"><div class="no-trades">No outstanding trades</div></div></div>
</div></div>`;
};

test('claims: Sleeper\'s My Waivers dialog shows its claims two lines each, the clear time and bid once on the add\'s line, with Edit and Cancel in reach', async () => {
  documentBody = claimsPage(16);
  const look = async () => {
    await page.goto(`https://sleeper.com/leagues/${LEAGUE}/league`);
    await page.locator('.trans-item').first().waitFor();
    return page.evaluate(() => {
      const panel = document.querySelector('.waivers-panel').getBoundingClientRect();
      const rows = [...document.querySelectorAll('.trans-item')].map((el) => el.getBoundingClientRect());
      const first = document.querySelector('.trans-item');
      const clear = first.querySelector('.clear').getBoundingClientRect();
      const add = first.querySelector('.add-player').getBoundingClientRect();
      const actions = [...first.querySelectorAll('.action-btns')].map((el) => el.getBoundingClientRect());
      return {
        inView: rows.filter((r) => r.bottom <= panel.bottom).length,
        row: Math.round(rows[0].height),
        bids: (first.innerText.match(/\$9/g) || []).length,
        pill: { lines: Math.round(clear.height / 14), onAddLine: clear.top >= add.top - 1 && clear.bottom <= add.bottom + 1 },
        actionsIn: actions.every((a) => a.right <= panel.right && a.left >= panel.left),
        scrollsSideways: document.querySelector('.waivers-panel').scrollWidth > document.querySelector('.waivers-panel').clientWidth,
      };
    });
  };

  // Sleeper's own (the extension's switch kept off on this page): four claims in view, the bid twice, the pill three lines high.
  await page.addInitScript(() => new MutationObserver(() => document.documentElement?.removeAttribute('data-snp-claims')).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-snp-claims'] }));
  const sleeper = await look();
  assert.ok(sleeper.inView <= 5, `Sleeper: ${sleeper.inView} claims in view`);
  assert.equal(sleeper.bids, 2, 'Sleeper: the bid twice');
  assert.equal(sleeper.pill.lines, 3, 'Sleeper: the pill three lines high');

  // With the extension: more than twice as many claims, the bid once, the pill on the add's line.
  await page.close();
  page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  const fixed = await look();
  assert.ok(fixed.inView >= 10 && fixed.inView > 2 * sleeper.inView, `${fixed.inView} claims in view against Sleeper's ${sleeper.inView}`);
  assert.ok(fixed.row <= 56, `a claim is ${fixed.row}px tall`);
  assert.equal(fixed.bids, 1, 'the bid once');
  assert.deepEqual(fixed.pill, { lines: 1, onAddLine: true });
  assert.equal(fixed.actionsIn, true, 'Edit and Cancel in the dialog');
  assert.equal(fixed.scrollsSideways, false);
  await page.screenshot({ path: `${OUT}claims.png`, clip: { x: 360, y: 80, width: 720, height: 740 } });
  assert.deepEqual(pageErrors, []);
});

test('a page left open into the next week: the week on now moves on, and the week shown is no longer upcoming', async () => {
  // Its own tab: the minutes that pass below are the browser's virtual time, which never goes back to real time.
  const first = page;
  page = await context.newPage();
  try {
    documentBody = LOGGED_OUT;
    await page.goto(TEAM_URL);
    await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
    await page.locator(panel('[data-action="next"]')).click();
    await page.locator(panel('.week-label .ahead')).waitFor();
    assert.equal(await shadowText('.week-label b'), 'Week 2');
    // Sleeper moves on to week 2. The page asks again only once ten minutes have passed since it last did.
    sleeper.nbaWeek = 2;
    const asked = [];
    page.on('request', (r) => { if (r.url().endsWith('/v1/state/nba')) asked.push(r.url()); });
    const cdp = await context.newCDPSession(page);
    for (let minute = 0; minute < 15 && (await page.locator(panel('.week-label .ahead')).count()); minute++) {
      const spent = new Promise((resolve) => cdp.once('Emulation.virtualTimeBudgetExpired', resolve));
      await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetchesPending', budget: 60e3 });
      await spent;
    }
    assert.equal(await page.locator(panel('.week-label .ahead')).count(), 0, 'week 2 is the week on now');
    assert.equal(await shadowText('.week-label b'), 'Week 2', 'still the week that was shown');
    assert.equal(asked.length, 2, 'Sleeper was asked once, and the league loaded afresh');
    await page.locator(panel('.card .days')).first().waitFor();
    await page.screenshot({ path: `${OUT}week-moved-on.png` });
  } finally {
    sleeper.nbaWeek = 1;
    await page.close();
    page = first;
  }
});

test('a playoff week ahead: the week picker marks it, with its round on hover, and it fits', async () => {
  // The playoffs moved up to week 2, so the week after the one on now is their first.
  sleeper.leagueSettings = { playoff_week_start: 2, playoff_teams: 4 };
  try {
    documentBody = LOGGED_OUT;
    await page.goto(TEAM_URL);
    await page.locator(panel('.card .days')).first().waitFor({ timeout: 30000 });
    assert.equal(await page.locator(panel('.week-label .playoffs')).count(), 0, 'the regular season');
    await page.locator(panel('[data-action="next"]')).click();
    const tag = page.locator(panel('.week-label .playoffs'));
    await tag.waitFor();
    assert.equal(await shadowText('.week-label b'), 'Week 2');
    assert.equal(await tag.textContent(), 'Playoffs');
    assert.equal(await tag.getAttribute('title'), 'Playoffs: semifinals, for the teams that make it');
    assert.equal(await shadowText('.week-label .ahead'), 'Upcoming');
    await page.locator(panel('.card .days')).first().waitFor();
    await page.screenshot({ path: `${OUT}team-playoff-week.png` });
    await assertFitsAtWidths('team tab, a playoff week ahead');
  } finally {
    sleeper.leagueSettings = null;
  }
});
