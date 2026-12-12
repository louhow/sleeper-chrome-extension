import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSnp } from './load.js';

const { model, scoring } = loadSnp();
const plain = (x) => JSON.parse(JSON.stringify(x));

const score = (gameId, date, home, away, extra = {}) =>
  ({ game_id: gameId, date, start_time: Date.parse(`${date}T23:00:00Z`), status: 'pre_game', metadata: { home_team: { team: home }, away_team: { team: away } }, ...extra });

test('week runs Monday to Sunday around its first game', () => {
  const days = model.weekDays([score('a', '2026-10-21', 'LAL', 'GSW'), score('b', '2026-10-20', 'DET', 'BOS')]);
  assert.deepEqual(plain(days), ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
  assert.deepEqual(plain(model.weekDays([score('c', '2026-10-25', 'UTA', 'LAL')])).at(0), '2026-10-19', 'a Sunday belongs to the week before');
  assert.deepEqual(plain(model.weekDays([])), []);
});

test('a week is over the day after its Sunday', () => {
  const days = model.weekDays([score('a', '2026-10-21', 'LAL', 'GSW')]);
  assert.equal(model.weekOver(days, '2026-10-25'), false, 'its Sunday');
  assert.equal(model.weekOver(days, '2026-10-26'), true, 'the Monday after');
  assert.equal(model.weekOver([], '2026-10-26'), false, 'no games known');
  assert.equal(model.weekOver(undefined, '2026-10-26'), false, 'not loaded');
});

test('player days pair each game with home/away, projection and actual points', () => {
  const games = [score('g1', '2026-10-21', 'LAL', 'GSW'), score('g2', '2026-10-25', 'UTA', 'LAL', { status: 'complete' })];
  const settings = { pts: 1 };
  const week = {
    days: model.weekDays(games),
    gamesByTeam: model.gamesByTeam(games),
    proj: model.pointsByGame([{ player_id: '1970', game_id: 'g1', stats: { pts: 30.79 } }, { player_id: '1970', game_id: 'g2', stats: { pts: 39.83 } }], settings, scoring.scoreStats),
    actual: model.pointsByGame([{ player_id: '1970', game_id: 'g2', stats: { pts: 41 } }], settings, scoring.scoreStats),
  };
  const days = model.playerDays(week, 'LAL', '1970');
  assert.equal(days.length, 7);
  assert.deepEqual(plain(days.filter((d) => d.game).map((d) => [d.date, d.home ? 'vs' : '@', d.opponent, d.proj, d.actual ?? null])),
    [['2026-10-21', 'vs', 'GSW', 30.79, null], ['2026-10-25', '@', 'UTA', 39.83, 41]]);
  assert.equal(model.lockInDefault(days), 39.83, 'unlocked players score their final game');
  assert.equal(model.lockInDefault(model.playerDays(week, 'NYK', 'x')), null, 'no games, no projection');
  assert.equal(model.lockInDefault(model.playerDays(week, 'LAL', 'unprojected')), null, 'unprojected final game, no projection');
});

test('owned picks follow trades in both directions', () => {
  const picks = model.ownedPicks({
    rosterId: 10,
    rosterIds: [8, 9, 10],
    seasons: ['2027', '2028'],
    rounds: 2,
    traded: [
      { season: '2027', round: 1, roster_id: 10, owner_id: 9 },
      { season: '2027', round: 2, roster_id: 8, owner_id: 10 },
      { season: '2028', round: 1, roster_id: 10, owner_id: 8 },
    ],
  });
  assert.deepEqual(plain(picks), [
    { season: '2027', round: 2, original: 8 },
    { season: '2027', round: 2, original: 10 },
    { season: '2028', round: 2, original: 10 },
  ]);
});

const lineup = () => ({
  slots: ['PG', 'G', 'F', 'C', 'UTIL'],
  starters: ['pg', 'sg', 'sf', '0', 'c2'],
  bench: ['pf', 'c', 'pgsg'],
  players: {
    pg: { positions: ['PG'] },
    sg: { positions: ['SG'] },
    sf: { positions: ['SF'] },
    c2: { positions: ['C'] },
    pf: { positions: ['PF'] },
    c: { positions: ['C', 'PF'] },
    pgsg: { positions: ['PG', 'SG'] },
  },
});

test('swap targets respect slot eligibility in both directions', () => {
  const l = lineup();
  // The PG could slide to G or UTIL, but neither occupant can play PG in return.
  assert.deepEqual(plain(model.swapTargets('s:0', l)), ['b:pgsg']);
  // The G-slot SG could go to UTIL, but the center there can't play G.
  assert.deepEqual(plain(model.swapTargets('s:1', l)), ['b:pgsg']);
  // Empty C slot takes any bench player who can play C; UTIL's C can slide over too.
  assert.deepEqual(plain(model.swapTargets('s:3', l)), ['s:4', 'b:c']);
  // A bench big can go to F, C (empty) or UTIL, never another bench spot.
  assert.deepEqual(plain(model.swapTargets('b:c', l)), ['s:2', 's:3', 's:4']);
});

test('applying a swap moves players between slots and the bench', () => {
  const l = lineup();
  const starters = (from, to) => plain(model.applyMove(from, to, l).starters);
  assert.deepEqual(starters('s:0', 's:1'), ['sg', 'pg', 'sf', '0', 'c2']);
  assert.deepEqual(starters('b:c', 's:3'), ['pg', 'sg', 'sf', 'c', 'c2'], 'bench player fills an empty slot');
  assert.deepEqual(starters('s:2', 'b:pf'), ['pg', 'sg', 'pf', '0', 'c2'], 'benched starter just drops out');
});

test('scores at stake: a starter leaving the lineup with a locked, final, lockable or maybe score; nothing for the rest', () => {
  const games = [
    score('g1', '2026-10-20', 'LAL', 'GSW', { status: 'complete' }),
    score('g2', '2026-10-23', 'LAL', 'DEN'),
    score('g3', '2026-10-20', 'BOS', 'MIA', { status: 'complete' }),
  ];
  const week = { days: model.weekDays(games), gamesByTeam: model.gamesByTeam(games), proj: {}, actual: { pg: { g1: 31.5 }, c2: { g3: 20 } } };
  const now = Date.parse('2026-10-21T12:00:00Z');
  const base = { slots: ['PG', 'G', 'C'], starters: ['pg', 'sg', 'c2'], bench: ['pgsg'], week, locks: {}, started: null,
    players: { pg: { team: 'LAL' }, sg: { team: 'NOP' }, c2: { team: 'BOS' }, pgsg: { team: 'LAL' } } };
  const out = (l, starters, extra = {}) => plain(model.scoresAtStake(l, { starters, taxi: [], reserve: [], ...extra }, now));
  // The PG's finished game can still be locked (next game not tipped off); the C played their only game, so it counts.
  assert.deepEqual(out(base, ['pgsg', 'sg', 'c2']).map(({ id, to, points, why, day }) => [id, to, points, why, day.game.id]), [['pg', 'bench', 31.5, 'lockable', 'g1']]);
  assert.deepEqual(out(base, ['pg', 'sg', '0']).map(({ id, points, why }) => [id, points, why]), [['c2', 20, 'final']]);
  assert.deepEqual(out({ ...base, locks: { pg: 'g1' } }, ['pgsg', 'sg', 'c2']).map(({ why }) => why), ['locked']);
  assert.deepEqual(out({ ...base, started: () => null }, ['pgsg', 'sg', 'c2']).map(({ why }) => why), ['maybe'], 'unseen at tip-off');
  // Played on the bench, with a game left: no lock to lose. A starter with nothing played yet: nothing either.
  assert.deepEqual(out({ ...base, started: () => false }, ['pgsg', 'sg', 'c2']), []);
  assert.deepEqual(out(base, ['pg', 'pgsg', 'c2']), [], 'the G has no game yet');
  // Starters trading slots keep their scores; where the leaver lands is named.
  assert.deepEqual(out(base, ['sg', 'pg', 'c2']), []);
  assert.equal(out(base, ['pgsg', 'sg', 'c2'], { reserve: ['pg'] })[0].to, 'IR');
  assert.equal(out(base, ['pgsg', 'sg', 'c2'], { taxi: ['pg'] })[0].to, 'taxi');
  // Once the next game has tipped off, the window is shut and the game left means nothing counts yet.
  assert.deepEqual(plain(model.scoresAtStake(base, { starters: ['pgsg', 'sg', 'c2'], taxi: [], reserve: [] }, Date.parse('2026-10-24T01:00:00Z'))), []);
});

const day = (id, date, status, start, extra = {}) =>
  ({ date, game: { id, date, status, start: Date.parse(start) }, opponent: 'GSW', home: true, proj: 30, ...extra });
const NOW = Date.parse('2026-10-22T12:00:00Z');

test('lock-in: a finished game is lockable until the next game starts', () => {
  const days = [
    day('g1', '2026-10-21', 'complete', '2026-10-21T23:00:00Z', { actual: 34.5 }),
    day('g2', '2026-10-23', 'pre_game', '2026-10-23T23:00:00Z'),
  ];
  const st = model.lockState(days, undefined, NOW);
  assert.equal(st.lockable, true);
  assert.equal(st.current.game.id, 'g1');
  assert.equal(st.counted, null, 'nothing counts yet');
  assert.equal(st.yetToPlay, true);
  const tipped = model.lockState(days, undefined, Date.parse('2026-10-23T23:05:00Z'));
  assert.equal(tipped.lockable, false, 'window closes at the next tip-off');
  assert.equal(tipped.current.game.id, 'g2');
});

test('lock-in: a locked game counts and is final; otherwise the last game counts', () => {
  const days = [
    day('g1', '2026-10-21', 'complete', '2026-10-21T23:00:00Z', { actual: 34.5 }),
    day('g2', '2026-10-23', 'complete', '2026-10-23T23:00:00Z', { actual: 12 }),
  ];
  const locked = model.lockState(days, 'g1', NOW);
  assert.deepEqual([locked.locked.game.id, locked.points, locked.lockable, locked.yetToPlay], ['g1', 34.5, false, false]);
  const unlocked = model.lockState(days, undefined, NOW);
  assert.deepEqual([unlocked.counted.game.id, unlocked.points], ['g2', 12]);
  assert.equal(model.lockState(days, { game_id: 'g1' }, NOW).locked.game.id, 'g1', 'object-shaped locks work too');
  assert.equal(model.lockState([day('g3', '2026-10-24', 'pre_game', '2026-10-24T23:00:00Z')], undefined, NOW).lockable, false,
    'nothing to lock before the first game ends');
});

test("win probability matches Sleeper's (37% vs 63% at 157.23 vs 181.21)", () => {
  const [a, b] = model.winProbability(0, 157.23, 0, 181.21);
  assert.equal(Math.round(a * 100), 37);
  assert.equal(Math.round(b * 100), 63);
  assert.deepEqual(plain(model.winProbability(120, 120, 100, 100)), [1, 0], 'final scores decide it');
  const [lo] = model.winProbability(0, 50, 0, 400);
  assert.equal(lo, 0.01, 'clamped to 1-99%');
});

test('win probability: a settled tie is a coin flip, missing numbers count as 0, no projection stays finite', () => {
  assert.deepEqual(plain(model.winProbability(0, 0, 0, 0)), [0.5, 0.5], 'no points and no projections');
  assert.deepEqual(plain(model.winProbability(40, 40, 40, 40)), [0.5, 0.5], 'a finished tie');
  assert.deepEqual(plain(model.winProbability(null, null, 10, 10)), [0, 1], 'side one has nothing, side two is settled at 10');
  assert.deepEqual(plain(model.winProbability(undefined, 20, 0, 20)), plain(model.winProbability(0, 20, 0, 20)));
  for (const p of model.winProbability(5, 0, 0, 10)) assert.ok(Number.isFinite(p), 'a projection of 0 never divides by zero');
});

test('playoff spots come from the league rules; none without a playoff week, in a chopped league, or when every team is in', () => {
  const spots = (settings, extra = {}) => model.playoffSpots({ settings, total_rosters: 14, ...extra });
  assert.equal(spots({ playoff_week_start: 19, playoff_teams: 6, num_teams: 14 }), 6, 'the NBA league');
  assert.equal(spots({ playoff_week_start: 0, playoff_teams: 6, num_teams: 10 }), 0, 'Sleeper\'s Premier League leagues carry a default playoff_teams but no playoffs');
  assert.equal(spots({ num_teams: 18, type: 3 }), 0, 'a chopped league');
  assert.equal(spots({ playoff_week_start: 15, playoff_teams: 6, num_teams: 18, type: 3 }), 0, 'a chopped league, whatever else its settings say');
  assert.equal(spots({ playoff_week_start: 15, playoff_teams: 14, num_teams: 14 }), 0, 'everyone in: nothing to draw a line between');
  assert.equal(spots({ playoff_week_start: 15, playoff_teams: 4 }), 4, 'team count from total_rosters when the settings lack it');
  assert.equal(spots({ playoff_week_start: 15 }), 0);
  assert.equal(model.playoffSpots(null), 0);
});

test('clinches: only what no result can change while games are left, else Sleeper\'s final ranks', () => {
  const league = (extra = {}) => ({ settings: { playoff_week_start: 15, start_week: 1, playoff_teams: 6, num_teams: 12, ...extra } });
  const rosters = (records) => records.map(([wins, losses, ties = 0], i) => ({ roster_id: i + 1, settings: { wins, losses, ties } }));
  // 10 of 14 weeks played, 4 left: 9-1 can't be caught by the 4-6 teams (8 at most), but five others can reach 9.
  const mid = rosters([[9, 1], [9, 1], [7, 3], [7, 3], [5, 5], [5, 5], [4, 6], [4, 6], [4, 6], [2, 8], [2, 8], [2, 8]]);
  assert.deepEqual(plain(model.clinches(league(), mid, null)), { 1: 'in', 2: 'in' }, 'two clinch the playoffs, no bye yet, nobody out');
  // Against a median, two games a week: 8 left. 3-17 reaches 11 at most, and six teams have more than 11 already.
  const median = rosters([[18, 2], [15, 5], [14, 6], [13, 7], [12, 8], [12, 8], [10, 10], [7, 13], [6, 14], [6, 14], [4, 16], [3, 17]]);
  assert.deepEqual(plain(model.clinches(league({ league_average_match: 1 }), median, null)), { 12: 'out' });
  // One week left: 12-0 can't be caught, 10-2 only by it; 7-5 and 6-6 are still in the race (a tie on wins could go either way).
  const late = rosters([[12, 0], [10, 2], [8, 4], [8, 4], [8, 4], [7, 5], [6, 6], [4, 8], [3, 9], [3, 9], [2, 10], [1, 11]]);
  assert.deepEqual(plain(model.clinches(league({ playoff_week_start: 14 }), late, null)),
    { 1: 'top', 2: 'bye', 3: 'in', 4: 'in', 5: 'in', 8: 'out', 9: 'out', 10: 'out', 11: 'out', 12: 'out' });
  // Regular season over: Sleeper's ranks decide, tiebreakers and all.
  const lateLeague = league({ playoff_week_start: 13 });
  const ranks = Object.fromEntries(late.map((r) => [r.roster_id, r.roster_id]));
  assert.deepEqual(plain(model.clinches(lateLeague, late, ranks)),
    { 1: 'top', 2: 'bye', 3: 'in', 4: 'in', 5: 'in', 6: 'in', 7: 'out', 8: 'out', 9: 'out', 10: 'out', 11: 'out', 12: 'out' });
  // Byes fill the bracket to a power of two: none for 4 or 8 teams, one (the top seed) for 7.
  assert.equal(model.clinches(league({ playoff_week_start: 13, playoff_teams: 4 }), late, ranks)[2], 'in');
  assert.equal(model.clinches(league({ playoff_week_start: 13, playoff_teams: 7 }), late, ranks)[2], 'in');
  assert.equal(model.clinches(league({ playoff_week_start: 13, playoff_teams: 7 }), late, ranks)[1], 'top');
  assert.deepEqual(plain(model.clinches(league({ divisions: 2 }), mid, null)), {}, 'division winners take seeds: nothing until it\'s over');
  assert.deepEqual(plain(model.clinches(league({ playoff_week_start: 0 }), mid, null)), {}, 'no playoffs');
  assert.deepEqual(plain(model.clinches(league({ playoff_week_start: 5 }), mid, null)), {}, 'more games played than the season has: the count is off');
});

test('a past season\'s league is on its last scored week; the current season\'s on Sleeper\'s', () => {
  const state = { week: 11, display_week: 10, season: '2026', league_season: '2026' };
  assert.equal(model.pastSeasonWeek({ season: '2021', settings: { last_scored_leg: 17, leg: 17, playoff_week_start: 15 } }, state), 17);
  assert.equal(model.pastSeasonWeek({ season: '2021', settings: { playoff_week_start: 15 } }, state), 14);
  assert.equal(model.pastSeasonWeek({ season: '2026', settings: { last_scored_leg: 10 } }, state), null);
  assert.equal(model.pastSeasonWeek({ season: '2026' }, { season: '2026' }), null);
});

test('standings ranks use roster_standings, else record then waiver order', () => {
  const rosters = [
    { roster_id: 1, settings: { wins: 0, waiver_position: 14 } },
    { roster_id: 10, settings: { wins: 0, waiver_position: 3 } },
    { roster_id: 5, settings: { wins: 1, waiver_position: 7 } },
  ];
  assert.deepEqual(plain(model.standingsRanks(rosters, [])), { 5: 1, 10: 2, 1: 3 });
  assert.deepEqual(plain(model.standingsRanks(rosters, [{ roster_id: 1, rank: 1 }])), { 1: 1 });
});

// Taxi: league allows non-rookies with up to 2 years; roster is full with 1 open taxi slot.
const taxiLineup = (overrides = {}) => ({
  ...lineup(),
  bench: ['rookie', 'vet'],
  taxi: ['kid'],
  taxiEditable: true,
  taxiOpen: true,
  taxiRoom: 1,
  benchRoom: 0,
  settings: { taxi_slots: 2, taxi_years: 2, taxi_allow_vets: 1, taxi_deadline: 4 },
  players: {
    ...lineup().players,
    pg: { positions: ['PG'], years_exp: 1 },
    rookie: { positions: ['SF'], years_exp: 0 },
    vet: { positions: ['C'], years_exp: 9 },
    kid: { positions: ['PG'], years_exp: 2 },
  },
  ...overrides,
});

test('taxi eligibility follows experience settings', () => {
  const s = { taxi_years: 2, taxi_allow_vets: 1 };
  assert.equal(model.taxiEligible({ years_exp: 2 }, s), true, 'up to and including taxi_years');
  assert.equal(model.taxiEligible({ years_exp: 3 }, s), false);
  assert.equal(model.taxiEligible({ years_exp: 1 }, { ...s, taxi_allow_vets: 0 }), false, 'rookies only');
  assert.equal(model.taxiEligible({ years_exp: 0 }, { ...s, taxi_allow_vets: 0 }), true);
  assert.equal(model.taxiEligible({ years_exp: 12 }, { taxi_years: 0, taxi_allow_vets: 1 }), true, '0 = no limit');
});

test('taxi window: open until the deadline, then one-way', () => {
  const s = { taxi_deadline: 4 };
  assert.equal(model.taxiOpen(s, 'regular', 1, false), true, 'week 1 before tip-off');
  assert.equal(model.taxiOpen(s, 'regular', 1, true), false, 'locked once week 1 starts');
  assert.equal(model.taxiOpen(s, 'regular', 2, false), false);
  assert.equal(model.taxiOpen(s, 'off', 1, true), true, 'offseason');
  assert.equal(model.taxiOpen({ taxi_deadline: 2 }, 'pre', 2, true), true, 'through preseason week 2');
  assert.equal(model.taxiOpen({ taxi_deadline: 2 }, 'pre', 3, false), false);
  assert.equal(model.taxiOpen({ taxi_deadline: 0 }, 'regular', 9, true), true, 'no deadline');
});

test('taxi moves while open: eligible players go on, displaced taxi players come off', () => {
  const l = taxiLineup();
  assert.deepEqual(plain(model.swapTargets('b:rookie', l)), ['s:2', 's:4', 't:kid', 'te:0'], 'lineup swaps, plus taxi for an eligible player');
  assert.deepEqual(plain(model.swapTargets('b:vet', l)), ['s:3', 's:4'], 'lineup moves only: a 9-year vet is too experienced for taxi');
  assert.deepEqual(plain(model.swapTargets('t:kid', l)), ['s:0', 'b:rookie'],
    'taxi player trades with taxi-eligible starters whose slot it fits, or taxi-eligible bench players');
  assert.deepEqual(plain(model.swapTargets('te:0', l)), ['s:0', 'b:rookie'], 'an open slot takes any eligible player');
  assert.deepEqual(plain(model.applyMove('b:rookie', 't:kid', l)), { starters: l.starters, taxi: ['rookie'], reserve: [] });
  assert.deepEqual(plain(model.applyMove('s:0', 'te:0', l)), { starters: ['0', 'sg', 'sf', '0', 'c2'], taxi: ['kid', 'pg'], reserve: [] });
  assert.deepEqual(plain(model.applyMove('t:kid', 's:0', l)), { starters: ['kid', 'sg', 'sf', '0', 'c2'], taxi: ['pg'], reserve: [] });
});

test('taxi moves after the deadline: only off taxi, into an open bench spot', () => {
  const full = taxiLineup({ taxiOpen: false });
  assert.deepEqual(plain(model.swapTargets('t:kid', full)), [], 'roster full: nowhere to go');
  assert.deepEqual(plain(model.swapTargets('b:rookie', full)), ['s:2', 's:4'], 'lineup swaps still work, nothing moves onto taxi');
  const room = taxiLineup({ taxiOpen: false, benchRoom: 1 });
  assert.deepEqual(plain(model.swapTargets('t:kid', room)), ['be:0']);
  assert.deepEqual(plain(model.applyMove('t:kid', 'be:0', room)), { starters: room.starters, taxi: [], reserve: [] });
});

test('describeMove names where each moved player ends up', () => {
  const l = taxiLineup();
  const moves = (from, to) => plain(model.describeMove(l, model.applyMove(from, to, l)));
  assert.deepEqual(moves('b:rookie', 't:kid'), [{ id: 'kid', to: 'bench' }, { id: 'rookie', to: 'taxi' }]);
  assert.deepEqual(moves('t:kid', 's:0'), [{ id: 'pg', to: 'taxi' }, { id: 'kid', to: 'PG' }]);
  assert.deepEqual(moves('s:0', 's:1'), [{ id: 'pg', to: 'G' }, { id: 'sg', to: 'PG' }]);
});

// Starters pg, sg, sf, (empty), c2; bench: an Out center and a healthy guard; IR: one hurt player, one open slot.
const irLineup = (overrides = {}) => ({
  ...lineup(),
  bench: ['out', 'fine'],
  reserve: ['hurt'],
  reserveEditable: true,
  reserveRoom: 1,
  benchRoom: 0,
  settings: { reserve_slots: 2, reserve_allow_out: 1, reserve_allow_dtd: 1 },
  players: {
    ...lineup().players,
    pg: { positions: ['PG'], injury: 'Out' },
    out: { positions: ['C'], injury: 'Out' },
    fine: { positions: ['PG'] },
    hurt: { positions: ['PG', 'SG'], injury: 'IR' },
  },
  ...overrides,
});

test('IR eligibility: IR and PUP always, other statuses when the league allows them', () => {
  const settings = { reserve_allow_out: 1, reserve_allow_dtd: 1 };
  assert.equal(model.reserveEligible({ injury: 'Out' }, settings), true);
  assert.equal(model.reserveEligible({ injury: 'DTD' }, settings), true);
  assert.equal(model.reserveEligible({ injury: 'IR' }, {}), true);
  assert.equal(model.reserveEligible({ injury: 'Questionable' }, settings), false);
  assert.equal(model.reserveEligible({ injury: 'Sus' }, settings), false);
  assert.equal(model.reserveEligible({}, settings), false);
});

test('IR moves: eligible players go onto IR, and IR players come off into their spot', () => {
  const l = irLineup();
  assert.ok(model.swapTargets('b:out', l).includes('re:0'), 'an Out bench player can fill the open IR slot');
  assert.ok(model.swapTargets('b:out', l).includes('r:hurt'), 'or trade places with the IR player');
  assert.ok(model.swapTargets('s:0', l).includes('re:0'), 'an Out starter can go to IR');
  assert.ok(!model.swapTargets('b:fine', l).some((r) => r.startsWith('r')), 'a healthy player cannot');
  assert.deepEqual(plain(model.swapTargets('r:hurt', l)), ['s:0', 'b:out'], 'full roster: IR player only trades with eligible players it fits');
  assert.deepEqual(plain(model.applyMove('b:out', 're:0', l)), { starters: l.starters, taxi: [], reserve: ['hurt', 'out'] });
  assert.deepEqual(plain(model.applyMove('r:hurt', 's:0', l)), { starters: ['hurt', 'sg', 'sf', '0', 'c2'], taxi: [], reserve: ['pg'] });
  assert.deepEqual(plain(model.describeMove(l, model.applyMove('s:0', 're:0', l))), [{ id: 'pg', to: 'IR' }]);
});

test('IR players come off into an open spot only when the active roster has room', () => {
  const openUtil = { starters: ['pg', 'sg', 'sf', 'c2', '0'] };
  const room = irLineup({ ...openUtil, benchRoom: 1 });
  const targets = plain(model.swapTargets('r:hurt', room));
  assert.ok(targets.includes('be:0') && targets.includes('s:4'), 'open bench spot or the empty UTIL slot');
  assert.deepEqual(plain(model.applyMove('r:hurt', 'be:0', room)), { starters: room.starters, taxi: [], reserve: [] });
  assert.ok(!plain(model.swapTargets('r:hurt', irLineup(openUtil))).includes('s:4'), 'no room: the empty slot is off limits');
});

// A week where each player has their own team, so their games are theirs alone.
// games: { [player]: [[gameId, date, status, proj, actual?], ...] }
function optimizerWeek(games) {
  const scores = Object.entries(games).flatMap(([team, list]) => list.map(([id, date, status]) =>
    score(id, date, team, 'OPP', { status })));
  const rows = (i) => Object.entries(games).flatMap(([pid, list]) => list.filter((g) => g[i] != null)
    .map((g) => ({ player_id: pid, game_id: g[0], stats: { pts: g[i] } })));
  return {
    days: model.weekDays(scores),
    gamesByTeam: model.gamesByTeam(scores),
    proj: model.pointsByGame(rows(3), { pts: 1 }, scoring.scoreStats),
    actual: model.pointsByGame(rows(4), { pts: 1 }, scoring.scoreStats),
  };
}
// Score colors as in an NBA league like the extension's: green from 24, yellow from 15.
const NBA_TIERS = { all: [15, 24], positions: {} };
const optimizerLineup = (slots, starters, bench, positions, games, locks = {}) => ({
  slots, starters, bench, locks, tiers: NBA_TIERS,
  players: Object.fromEntries(Object.entries(positions).map(([id, pos]) => [id, { team: id, positions: pos }])),
  week: optimizerWeek(games),
});
const OPT_NOW = Date.parse('2026-10-21T12:00:00Z');

test('best lineup: scarce positions go to the players who can only fill them', () => {
  // Putting the C/PF star at C (their first position) would leave F to the weaker wing.
  const l = optimizerLineup(['C', 'F'], ['big', 'sf'], ['cen'], { big: ['C', 'PF'], cen: ['C'], sf: ['SF'] }, {
    big: [['b1', '2026-10-22', 'pre_game', 40]],
    cen: [['c1', '2026-10-22', 'pre_game', 30]],
    sf: [['s1', '2026-10-22', 'pre_game', 25]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['cen', 'big']);
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['cen', 'BN', 'C'], ['big', 'C', 'F'], ['sf', 'F', 'BN']]);
  assert.deepEqual([plan.before, plan.after], [65, 70]);
});

test('applying one slot of a plan: a bench swap alone, linked moves together', () => {
  // PG: a -> b (b from the bench), C: big -> cen with big moving to F and sf to the bench.
  const current = ['a', 'big', 'sf', 'keep'];
  const planned = ['b', 'cen', 'big', 'keep'];
  assert.deepEqual(plain(model.applySlot(current, planned, 0)), { starters: ['b', 'big', 'sf', 'keep'], slots: [0] });
  const linked = { starters: ['a', 'cen', 'big', 'keep'], slots: [1, 2] };
  assert.deepEqual(plain(model.applySlot(current, planned, 1)), linked);
  assert.deepEqual(plain(model.applySlot(current, planned, 2)), linked, 'from either end of the chain');
  // Two starters trading slots go together; an empty slot filled from the bench goes alone.
  assert.deepEqual(plain(model.applySlot(['x', 'y', '0'], ['y', 'x', 'z'], 1)), { starters: ['y', 'x', '0'], slots: [0, 1] });
  assert.deepEqual(plain(model.applySlot(['x', 'y', '0'], ['y', 'x', 'z'], 2)), { starters: ['x', 'y', 'z'], slots: [2] });
  assert.deepEqual(plain(model.applySlot(current, planned, 3)), { starters: current, slots: [] }, 'nothing to change');
});

test('best lineup: a starter with no games left keeps the slot while their final game beats the bench', () => {
  const l = optimizerLineup(['F'], ['done'], ['bench'], { done: ['SF'], bench: ['SF'] }, {
    done: [['d1', '2026-10-20', 'complete', 30, 44]],
    bench: [['b1', '2026-10-23', 'pre_game', 25]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.changes), [], 'their 44 stays in the slot');
  assert.equal(plan.info.done.final, 44);
  assert.equal(plan.week.before, 44, 'the week counts their final game');
});

test('best lineup: nothing beats today for a slot with nothing left, so it goes to the next day that gets played', () => {
  // Saturday is next for `sat` alone. `done` has only a 12 to keep; `sun` plays Sunday, projected 24; `low` Sunday, 9.
  const games = {
    done: [['d1', '2026-10-20', 'complete', 30, 12]],
    sat: [['s1', '2026-10-22', 'pre_game', 20]],
    sun: [['n1', '2026-10-23', 'pre_game', 24]],
    low: [['l1', '2026-10-23', 'pre_game', 9]],
  };
  const l = optimizerLineup(['F', 'UTIL'], ['done', 'sat'], ['sun', 'low'], { done: ['SF'], sat: ['PG'], sun: ['PF'], low: ['SF'] }, games);
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['sun', 'sat']);
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['sun', 'BN', 'F'], ['done', 'F', 'BN']]);
  assert.deepEqual(plain(plan.future.sun).gain, 12);
  assert.equal(plan.future.sun.date, '2026-10-23');
  // Their kept 12 beats a Sunday projected 9: stays.
  l.bench = ['low'];
  assert.deepEqual(plain(model.bestLineup(l, OPT_NOW).changes), []);
});

test('best lineup: a starter with a worthwhile later game is not benched for a zero projection today', () => {
  // `sat` plays Saturday (next). `sun` holds F with Sunday's 27 to come; `out` is projected 0 Saturday.
  const l = optimizerLineup(['F', 'UTIL'], ['sun', 'sat'], ['out'], { sun: ['PF'], sat: ['PG'], out: ['PF'] }, {
    sun: [['n1', '2026-10-23', 'pre_game', 27]],
    sat: [['s1', '2026-10-22', 'pre_game', 20]],
    out: [['o1', '2026-10-22', 'pre_game', 0], ['o2', '2026-10-24', 'pre_game', 0]],
  });
  assert.deepEqual(plain(model.bestLineup(l, OPT_NOW).changes), []);
});

test('best lineup: picks for the next day of games, so a starter without one sits until their next game', () => {
  // Thursday is next. Two plays and starts; one only plays Friday, so they wait for Friday's run.
  const l = optimizerLineup(['UTIL'], ['two'], ['one', 'done'], { two: ['PG'], one: ['SG'], done: ['SF'] }, {
    two: [['t1', '2026-10-22', 'pre_game', 12], ['t2', '2026-10-24', 'pre_game', 10]],
    one: [['o1', '2026-10-23', 'pre_game', 16]],
    done: [['d1', '2026-10-20', 'complete', 50, 48]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.equal(plan.date, '2026-10-22');
  assert.deepEqual(plain(plan.changes), [], 'one has no game Thursday');
  assert.deepEqual([plan.before, plan.after], [12, 12]);
  // Friday: two's Thursday game is done, so one starts and two can come back Saturday.
  l.week = optimizerWeek({
    two: [['t1', '2026-10-22', 'complete', 12, 6], ['t2', '2026-10-24', 'pre_game', 15]],
    one: [['o1', '2026-10-23', 'pre_game', 9]],
    done: [['d1', '2026-10-20', 'complete', 50, 48]],
  });
  const fri = model.bestLineup(l, Date.parse('2026-10-23T12:00:00Z'));
  assert.equal(fri.date, '2026-10-23');
  assert.deepEqual(plain(fri.changes.map((c) => [c.id, c.to, c.today, c.perGame, c.gamesLeft, c.lost])),
    [['one', 'UTIL', 9, 9, 1, null], ['two', 'BN', null, 15, 1, null]], 'two\'s 6 is not worth locking over a 15 projection');
  assert.deepEqual([fri.before, fri.after], [0, 9]);
});

test('best lineup: slots no one can fill that day go to the best of the rest of the week', () => {
  // Only thu plays Thursday. The other slot goes to sun (16 a game) over sat (10) and none (no games).
  const l = optimizerLineup(['UTIL', 'UTIL'], ['sat', 'none'], ['sun', 'thu'], { sat: ['PG'], none: ['SG'], sun: ['SF'], thu: ['C'] }, {
    sat: [['a1', '2026-10-24', 'pre_game', 10]],
    none: [],
    sun: [['s1', '2026-10-25', 'pre_game', 16]],
    thu: [['t1', '2026-10-22', 'pre_game', 5]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters).sort(), ['sun', 'thu']);
  assert.deepEqual([plan.before, plan.after], [0, 5]);
});

test('best lineup: benching a starter with a lockable finished game flags the lost score', () => {
  const l = optimizerLineup(['F'], ['kj'], ['wing'], { kj: ['SF', 'PF'], wing: ['SF'] }, {
    kj: [['k1', '2026-10-20', 'complete', 10, 12.5], ['k2', '2026-10-23', 'pre_game', 9]],
    wing: [['w1', '2026-10-22', 'pre_game', 20]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  const benched = plan.changes.find((c) => c.id === 'kj');
  assert.equal(benched.to, 'BN');
  assert.deepEqual([benched.lost.game.id, benched.lost.actual, benched.goodScore], ['k1', 12.5, false], '12.5 is not a green score');
  assert.equal(plan.changes.find((c) => c.id === 'wing').lost, null, 'a bench player had nothing to lock');
  const green = optimizerLineup(['F'], ['kj'], ['wing'], { kj: ['SF', 'PF'], wing: ['SF'] }, {
    kj: [['k1', '2026-10-20', 'complete', 10, 24], ['k2', '2026-10-23', 'pre_game', 9]],
    wing: [['w1', '2026-10-22', 'pre_game', 30]],
  });
  const big = model.bestLineup(green, OPT_NOW).changes.find((c) => c.id === 'kj');
  assert.deepEqual([big.lost.actual, big.goodScore], [24, true], 'benching a green score is flagged');
  // Worth at least the lockable score: a 12.5 finished game beats a 12 projection.
  const close = optimizerLineup(['F'], ['kj'], ['wing'], { kj: ['SF', 'PF'], wing: ['SF'] }, {
    kj: [['k1', '2026-10-20', 'complete', 10, 12.5], ['k2', '2026-10-23', 'pre_game', 9]],
    wing: [['w1', '2026-10-22', 'pre_game', 12]],
  });
  assert.deepEqual(plain(model.bestLineup(close, OPT_NOW).changes), []);
});

test('open value: the best of Sleeper\'s projections for the games left', () => {
  assert.equal(model.openValue([]), 0);
  assert.equal(model.openValue([20]), 20);
  assert.equal(model.openValue([22.42, 22.99]), 22.99);
  assert.equal(model.openValue([37.72, 38.58, 43.49]), 43.49);
  assert.equal(model.openValue([39.97, 40.21, 32.39]), 40.21, 'an earlier game can be the best');
  assert.equal(model.openValue([0, 0]), 0, 'nothing projected is worth nothing');
});

test('best lineup: recommends locking a finished game that beats leaving the slot open', () => {
  const l = optimizerLineup(['F'], ['kj'], ['wing'], { kj: ['SF', 'PF'], wing: ['SF'] }, {
    kj: [['k1', '2026-10-20', 'complete', 10, 12.5], ['k2', '2026-10-23', 'pre_game', 9]],
    wing: [['w1', '2026-10-22', 'pre_game', 12]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.changes), []);
  // Keeping it open is worth the bench wing's 12 (more than kj's own 9), still short of 12.5.
  assert.deepEqual(plain(plan.locks.map((k) => [k.id, k.on, k.game.game.id, k.actual, k.open, k.openBy, k.gamesLeft])), [['kj', true, 'k1', 12.5, 12, 'wing', 1]]);
  assert.deepEqual(plain(plan.fixed), [], 'the lock isn\'t a reason to list them as staying put');
  // Unticked: not locked now, but kj keeps the slot (and the chance to lock it later).
  const open = model.bestLineup(l, OPT_NOW, { noLock: ['kj'] });
  assert.deepEqual(plain(open.locks.map((k) => [k.id, k.on])), [['kj', false]], 'still listed, to tick again');
  assert.deepEqual(plain(open.changes), []);
  // Behind what's still to come: not worth locking yet.
  l.week = optimizerWeek({
    kj: [['k1', '2026-10-20', 'complete', 10, 12.5], ['k2', '2026-10-23', 'pre_game', 20]],
    wing: [['w1', '2026-10-22', 'pre_game', 5]],
  });
  const later = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(later.locks), []);
  assert.deepEqual(plain(later.notYet.map(({ id, actual, open, game }) => ({ id, actual, open, game: game.game.id }))), [{ id: 'kj', actual: 12.5, open: 20, game: 'k1' }]);
  // No game left: the last game counts anyway, so there's nothing to lock.
  l.week = optimizerWeek({ kj: [['k1', '2026-10-20', 'complete', 10, 12.5]], wing: [['w1', '2026-10-22', 'pre_game', 5]] });
  assert.deepEqual(plain(model.bestLineup(l, OPT_NOW).locks), []);
  // Not your lineup to lock.
  assert.deepEqual(plain(model.bestLineup({ ...l, lockable: false }, OPT_NOW).locks), []);
});

test('best lineup: a lock shuts the slot to the bench too, so a bench player who fits it counts as keeping it open', () => {
  // tre's finished 20 beats his own game left (13), but locking him would shut luka out of PG for the week.
  const games = {
    tre: [['t1', '2026-10-20', 'complete', 10, 20], ['t2', '2026-10-22', 'pre_game', 13]],
    luka: [['l1', '2026-10-23', 'pre_game', 32]],
  };
  const l = optimizerLineup(['PG'], ['tre'], ['luka'], { tre: ['PG', 'SG'], luka: ['PG'] }, games);
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.locks), []);
  assert.deepEqual(plain(plan.notYet.map(({ id, open, openBy }) => ({ id, open, openBy }))), [{ id: 'tre', open: 32, openBy: 'luka' }]);
  // A bench player who can't play the slot doesn't count.
  const c = optimizerLineup(['PG'], ['tre'], ['luka'], { tre: ['PG', 'SG'], luka: ['C'] }, games);
  assert.deepEqual(plain(model.bestLineup(c, OPT_NOW).locks.map((k) => [k.id, k.openBy])), [['tre', null]]);
});

test('stat line: the box score as Sleeper shows it, steals and fouls only when there are some', () => {
  assert.equal(model.statLine({ gp: 1, pts: 26, reb: 4, ast: 4, fgm: 9, fga: 22, tpm: 4, tpa: 9, ftm: 4, fta: 4, to: 3, pf: 2 }), '26 PTS, 4 REB, 4 AST, 9/22 FG, 4/9 3PM, 4/4 FT, 3 TO, 2 PF');
  assert.equal(model.statLine({ gp: 1, pts: 8, reb: 4, stl: 1, fgm: 2, fga: 7, tpm: 2, tpa: 5, ftm: 2, fta: 2 }), '8 PTS, 4 REB, 0 AST, 2/7 FG, 2/5 3PM, 2/2 FT, 1 STL, 0 TO');
  assert.equal(model.statLine({}), null);
  assert.equal(model.statLine(undefined), null);
});

test('best lineup: a player about to be locked takes the most specific slot, leaving the flexible one open', () => {
  const games = {
    yax: [['y1', '2026-10-20', 'complete', 10, 30], ['y2', '2026-10-23', 'pre_game', 9]],
    dort: [['d1', '2026-10-22', 'pre_game', 5]],
    mpj: [['m1', '2026-10-22', 'pre_game', 30]],
  };
  const l = optimizerLineup(['SF', 'F'], ['dort', 'yax'], ['mpj'], { dort: ['SF'], yax: ['PF', 'SF'], mpj: ['PF', 'SF'] }, games);
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.locks.map((k) => [k.id, k.on])), [['yax', true]]);
  assert.equal(plan.starters[0], 'yax', 'locked at SF, not F');
  assert.equal(plan.starters[1], 'mpj', 'F stays for whoever is not locked');
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['yax', 'F', 'SF'], ['mpj', 'BN', 'F'], ['dort', 'SF', 'BN']]);
});

test('lineup history: who was starting at a time, from the lineups seen', () => {
  const t = (n) => n * 1e6; // about 17 minutes a step, so 100 steps is over a day
  let h = model.seeLineup([], ['a', 'b'], t(100));
  h = model.seeLineup(h, ['a', 'b'], t(200));
  h = model.seeLineup(h, ['c', 'b'], t(300));
  h = model.seeLineup(h, ['c', 'b'], t(400));
  assert.deepEqual(plain(h), [{ from: t(100), to: t(200), starters: ['a', 'b'] }, { from: t(300), to: t(400), starters: ['c', 'b'] }]);
  assert.deepEqual(plain(model.seeLineup(h, ['x'], t(350))), plain(h), 'an older read changes nothing');
  let many = [];
  for (let i = 0; i < 150; i++) many = model.seeLineup(many, [String(i)], i);
  assert.equal(many.length, 100, 'capped');
  assert.deepEqual(plain(many.at(-1).starters), ['149'], 'keeping the latest');
  assert.equal(model.startedAt(h, 'b', t(150)), true, 'inside a span');
  assert.equal(model.startedAt(h, 'c', t(150)), false);
  assert.equal(model.startedAt(h, 'a', t(150)), false, 'started it, but benched since (Sleeper: ineligible)');
  assert.equal(model.startedAt(h, 'b', t(250)), true, 'between spans that agree');
  const later = [{ from: t(100), to: t(200), starters: ['c'] }, { from: t(300), to: t(400), starters: ['a'] }];
  assert.equal(model.startedAt(later, 'a', t(250)), null, 'between spans that disagree: a change happened, but when?');
  assert.equal(model.startedAt(h, 'b', t(50)), null, 'before anything was seen');
  assert.equal(model.startedAt([], 'a', t(150)), null);
  // Seen while the game was on, the lineup can't have changed for it since tip-off.
  const live = [{ from: t(100), to: t(100), starters: ['x'] }, { from: t(260) + 5 * 60e3, to: t(260) + 5 * 60e3, starters: ['a'] }];
  assert.equal(model.startedAt(live, 'a', t(260)), true, 'read 5 minutes after tip-off');
  assert.equal(model.startedAt(live, 'a', t(260) - model.FROZEN_MS - 1), null, 'read after that game ended: unknown');
  // Sleeper's rule: moved to the bench since the game began, even if back now, makes it ineligible.
  const benched = [{ from: t(100), to: t(270), starters: ['a'] }, { from: t(280), to: t(280), starters: ['x'] }, { from: t(290), to: t(300), starters: ['a'] }];
  assert.equal(model.startedAt(benched, 'a', t(260)), false, 'benched after tip-off, then started again');
  assert.equal(model.startedAt(benched, 'a', t(285)), true, 'benched before this tip-off, starting while it was on: eligible');
  assert.equal(model.startedAt([{ from: t(100), to: t(100), starters: ['x'] }, { from: t(300), to: t(300), starters: ['x'] }], 'a', t(200)), false,
    'benched before and after: not starting');
});

test('lineup reads follow tip-offs: one per tip-off time, never on a timer', () => {
  const min = 60e3;
  const day = [100 * min, 100 * min, 130 * min, 160 * min, null]; // two games at once, then two more
  assert.deepEqual(plain(model.nextTipRead(day, 0, 5 * min, min)), { tip: 100 * min, at: 105 * min }, 'nothing until 5 minutes past the first');
  assert.deepEqual(plain(model.nextTipRead(day, 105 * min, 5 * min, min)), { tip: 130 * min, at: 135 * min }, 'games together share one read');
  assert.deepEqual(plain(model.nextTipRead(day, 102 * min, 5 * min, min)), { tip: 100 * min, at: 105 * min });
  assert.deepEqual(plain(model.nextTipRead(day, 104.5 * min, 5 * min, min)), { tip: 100 * min, at: 105.5 * min }, 'at least a minute apart');
  assert.equal(model.nextTipRead(day, 170 * min, 5 * min, min), null, 'none left');
  // A day of reads is one per tip-off time.
  let reads = 0;
  for (let next = model.nextTipRead(day, 0, 5 * min, min); next; next = model.nextTipRead(day, next.at, 5 * min, min)) reads += 1;
  assert.equal(reads, 3);
});

test('best lineup: a game played on the bench can\'t be locked after moving in, and an unseen one is recommended but flagged', () => {
  // dillon moved in after his finished game; it scored well over what's left, but he was on the bench for it.
  const games = {
    dillon: [['d1', '2026-10-20', 'complete', 10, 30], ['d2', '2026-10-22', 'pre_game', 10]],
    rui: [['r1', '2026-10-23', 'pre_game', 5]],
  };
  const l = optimizerLineup(['F'], ['dillon'], ['rui'], { dillon: ['SF'], rui: ['SF'] }, games);
  const benched = model.bestLineup({ ...l, started: () => false }, OPT_NOW);
  assert.deepEqual(plain(benched.locks), []);
  assert.deepEqual(plain(benched.maybe), []);
  const unseen = model.bestLineup({ ...l, started: () => null }, OPT_NOW);
  assert.deepEqual(plain(unseen.locks.map((k) => [k.id, k.actual, k.unsure])), [['dillon', 30, true]], 'recommended, flagged as unconfirmed');
  assert.deepEqual(plain(unseen.maybe.map((k) => [k.id, k.actual])), [['dillon', 30]]);
  const seen = model.bestLineup({ ...l, started: () => true }, OPT_NOW);
  assert.deepEqual(plain(seen.locks.map((k) => [k.id, k.unsure])), [['dillon', false]]);
});

test('best lineup: open value is Sleeper\'s best projection left; a score within a tenth of it is flagged as a close call', () => {
  const games = {
    // Locked 42.10 vs a best projection of 43.49 (Saturday): not worth locking, but close.
    wag: [['w1', '2026-10-20', 'complete', 30, 42.1], ['w2', '2026-10-22', 'pre_game', 37.72], ['w3', '2026-10-23', 'pre_game', 38.58], ['w4', '2026-10-25', 'pre_game', 43.49]],
    // 45.10 vs 40.21: worth locking, and clear.
    lend: [['l1', '2026-10-20', 'complete', 30, 45.1], ['l2', '2026-10-22', 'pre_game', 39.97], ['l3', '2026-10-23', 'pre_game', 40.21], ['l4', '2026-10-25', 'pre_game', 32.39]],
  };
  const l = optimizerLineup(['SF', 'PF'], ['wag', 'lend'], [], { wag: ['SF'], lend: ['PF'] }, games);
  const plan = model.bestLineup({ ...l, started: () => true }, OPT_NOW);
  assert.deepEqual(plain(plan.locks.map((k) => [k.id, k.open, k.close])), [['lend', 40.21, false]]);
  assert.deepEqual(plain(plan.notYet.map((k) => [k.id, k.open, k.close])), [['wag', 43.49, true]]);
});

test('best lineup: a starter with no games left keeps their final game, which counts without a lock', () => {
  // Sunday is next. jaquez is done for the week (21.5 Saturday): kept, that's his slot's score.
  // black plays Sunday (10.41); walter, on the bench, plays Sunday too (12.76) and fits either slot.
  const l = optimizerLineup(['G', 'SG'], ['jaquez', 'black'], ['walter'], { jaquez: ['SG', 'SF'], black: ['SG'], walter: ['SG', 'SF'] }, {
    jaquez: [['j1', '2026-10-24', 'complete', 20, 21.5]],
    black: [['b1', '2026-10-23', 'complete', 8, 0], ['b2', '2026-10-25', 'pre_game', 10.41]],
    walter: [['w1', '2026-10-25', 'pre_game', 12.76]],
  });
  const now = Date.parse('2026-10-25T12:00:00Z');
  // Whether jaquez started Saturday is unknown: his final game counts anyway, so walter replaces black.
  const plan = model.bestLineup({ ...l, started: () => null }, now);
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['walter', 'BN', 'SG'], ['black', 'SG', 'BN']]);
  // Known to have played it on the bench: it doesn't count for him, so he's the one to go.
  const benched = model.bestLineup({ ...l, started: (id) => (id === 'jaquez' ? false : null) }, now);
  assert.deepEqual(plain(benched.changes.map((c) => c.id).sort()), ['jaquez', 'walter']);
});

test('best lineup: a player being locked keeps their slot, and the lineup works around them', () => {
  // Without the lock, kj would slide to UTIL to make room for the pure SF at F.
  const l = optimizerLineup(['F', 'UTIL'], ['kj', 'pg'], ['sf'], { kj: ['SF', 'PF'], pg: ['PG'], sf: ['SF'] }, {
    kj: [['k1', '2026-10-20', 'complete', 10, 12.5], ['k2', '2026-10-23', 'pre_game', 9]],
    pg: [['p1', '2026-10-22', 'pre_game', 5]],
    sf: [['s1', '2026-10-22', 'pre_game', 20]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['kj', 'sf']);
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['sf', 'BN', 'UTIL'], ['pg', 'UTIL', 'BN']]);
  assert.deepEqual(plain(plan.locks.map((k) => k.id)), ['kj']);
});

test('best lineup: a player being locked can leave UTIL for a specific slot, freeing UTIL for a bench player', () => {
  // kj (SG/SF) sits at UTIL and gets locked. He can lock at F instead, so the guard on the bench takes UTIL
  // rather than a pure forward taking F and the guard staying out.
  const l = optimizerLineup(['G', 'F', 'UTIL'], ['pg', 'big', 'kj'], ['sf', 'guard'], { pg: ['PG'], big: ['SF', 'PF'], kj: ['SG', 'SF'], sf: ['SF'], guard: ['PG', 'SG'] }, {
    pg: [['p1', '2026-10-22', 'pre_game', 40]],
    big: [['b1', '2026-10-22', 'pre_game', 0]],
    kj: [['k1', '2026-10-20', 'complete', 40, 40], ['k2', '2026-10-23', 'pre_game', 10]],
    sf: [['s1', '2026-10-22', 'pre_game', 20]],
    guard: [['g1', '2026-10-22', 'pre_game', 30]],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['pg', 'kj', 'guard']);
  assert.deepEqual(plain(plan.locks.map((k) => k.id)), ['kj']);
});

test('best lineup: locked players and players in a game right now stay put', () => {
  const l = optimizerLineup(['G', 'UTIL'], ['lock', 'live'], ['star', 'benchLive'], { lock: ['PG'], live: ['SG'], star: ['PG'], benchLive: ['SG'] }, {
    lock: [['l1', '2026-10-20', 'complete', 5, 4]],
    live: [['v1', '2026-10-21', 'in_game', 1]],
    star: [['s1', '2026-10-22', 'pre_game', 50]],
    benchLive: [['b1', '2026-10-21', 'in_game', 60]],
  }, { lock: 'l1' });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['lock', 'live']);
  assert.deepEqual(plain(plan.changes), []);
  assert.deepEqual(plain(plan.fixed), [{ id: 'lock', reason: 'locked' }, { id: 'live', reason: 'live' }, { id: 'benchLive', reason: 'live' }]);
});

test('best lineup: ties keep players where they are, then fill empty slots', () => {
  const l = optimizerLineup(['G', 'UTIL', 'C'], ['pg', 'sg', '0'], ['c'], { pg: ['PG'], sg: ['PG', 'SG'], c: ['C'] }, {
    pg: [['p1', '2026-10-22', 'pre_game', 20]],
    sg: [['g1', '2026-10-22', 'pre_game', 20]],
    c: [],
  });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['pg', 'sg', 'c'], 'a player with no games still beats an empty slot');
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to])), [['c', 'BN', 'C']]);
});

test('score tiers: the league starters\' games in thirds, green from the top third, red under the bottom one', () => {
  const tiers = model.scoreTiers([0, 10, 20, 30, 40, 50, 60].map((points) => ({ points })));
  assert.deepEqual(plain(tiers.all), [20, 40]);
  assert.deepEqual([40, 55, 39.99, 20, 19.99, -2].map((x) => model.scoreTier(x, tiers)), ['green', 'green', 'yellow', 'yellow', 'red', 'red']);
  // Between two games, a third falls in proportion, as spreadsheets do it.
  assert.deepEqual(plain(model.scoreTiers([0, 10, 20, 30].map((points) => ({ points }))).all.map((x) => +x.toFixed(4))), [10, 20]);
  assert.equal(model.scoreTier(30, null), '', 'no games yet: no color');
  assert.equal(model.scoreTiers([]), null);
});

test('score tiers by position: each position its own thirds, with enough games; the rest use everyone\'s', () => {
  const games = [
    ...Array.from({ length: 40 }, (_, i) => ({ position: 'QB', points: 10 + i })),
    ...Array.from({ length: 40 }, (_, i) => ({ position: 'TE', points: i / 2 })),
    ...Array.from({ length: 5 }, () => ({ position: 'K', points: 8 })),
  ];
  const tiers = model.scoreTiers(games, { byPosition: true });
  assert.deepEqual(Object.keys(tiers.positions).sort(), ['QB', 'TE']);
  assert.equal(model.scoreTier(15, tiers, 'TE'), 'green', 'a TE\'s 15 is a great game');
  assert.equal(model.scoreTier(15, tiers, 'QB'), 'red', 'a QB\'s 15 is not');
  assert.equal(model.scoreTier(8, tiers, 'K'), model.scoreTier(8, { ...tiers, positions: {} }), 'too few kickers: everyone\'s thirds');
  assert.equal(tiers.games, 85);
});

test('tier samples: only the week\'s starters, only games played, scored with the league\'s settings', () => {
  const rows = [
    { player_id: 'a', stats: { gp: 1, pts: 10 } },
    { player_id: 'b', stats: { gp: 1, pts: 30 } },
    { player_id: 'c', stats: { pts: 0 } },
    { player_id: 'd', stats: { sp: 600, pts: 4 } },
  ];
  const out = model.tierSamples(rows, new Set(['a', 'c', 'd']), { pts: 2 }, scoring.scoreStats, (id) => id.toUpperCase());
  assert.deepEqual(plain(out), [{ position: 'A', points: 20 }, { position: 'D', points: 8 }]);
});

test('cheapest assignment matches brute force on random matrices', () => {
  // Deterministic pseudo-random numbers, so a failure always reproduces.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const brute = (cost, row = 0, used = new Set()) => {
    if (row === cost.length) return 0;
    let best = Infinity;
    cost[row].forEach((c, j) => {
      if (used.has(j)) return;
      used.add(j);
      best = Math.min(best, c + brute(cost, row + 1, used));
      used.delete(j);
    });
    return best;
  };
  for (let trial = 0; trial < 200; trial++) {
    const n = 1 + Math.floor(rand() * 5);
    const m = n + Math.floor(rand() * 3);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.floor(rand() * 20) - 10));
    const cols = model.cheapestAssignment(cost);
    assert.equal(new Set(cols).size, n, 'each row gets its own column');
    assert.equal(cols.reduce((sum, j, i) => sum + cost[i][j], 0), brute(cost), JSON.stringify(cost));
  }
});

const nfl = (slots, starters, bench, players, proj, played = {}) => ({
  slots, starters, bench, proj, played,
  players: Object.fromEntries(Object.entries(players).map(([id, p]) => [id, typeof p === 'string' ? { positions: [p] } : p])),
});

test('NFL best lineup: superflex goes to a QB only when that beats the flex options', () => {
  // Two QBs: the second QB (18) beats the best remaining WR (12) at SUPER_FLEX, and the WR takes FLEX.
  const l = nfl(['QB', 'WR', 'FLEX', 'SUPER_FLEX'], ['qb1', 'wr1', 'rb1', 'wr2'], ['qb2', 'wr3'],
    { qb1: 'QB', qb2: 'QB', wr1: 'WR', wr2: 'WR', wr3: 'WR', rb1: 'RB' },
    { qb1: 22, qb2: 18, wr1: 15, wr2: 12, wr3: 9, rb1: 8 });
  const plan = model.bestNflLineup(l);
  assert.deepEqual(plain(plan.starters), ['qb1', 'wr1', 'wr2', 'qb2']);
  assert.deepEqual(plain(plan.changes.map((c) => [c.id, c.from, c.to, c.proj])),
    [['wr2', 'SUPER_FLEX', 'FLEX', 12], ['qb2', 'BN', 'SUPER_FLEX', 18], ['rb1', 'FLEX', 'BN', 8]]);
  assert.deepEqual([plan.before, plan.after], [57, 67]);
});

test('NFL best lineup: kicked-off players stay put, ruled-out players are worth nothing', () => {
  const l = nfl(['RB', 'WR'], ['rb1', 'wr1'], ['rb2', 'wr2'],
    { rb1: 'RB', rb2: 'RB', wr1: 'WR', wr2: { positions: ['WR'], injury: 'Out' } },
    { rb1: 5, rb2: 20, wr1: 6, wr2: 25 }, { rb1: true, rb2: false });
  const plan = model.bestNflLineup(l);
  assert.deepEqual(plain(plan.starters), ['rb1', 'wr1'], 'rb1 already played; wr2 is Out');
  assert.deepEqual(plain(plan.fixed), [{ id: 'rb1', reason: 'played' }]);
  assert.deepEqual(plain(plan.changes), []);
  // Questionable players can start; the dialog highlights them.
  l.players.wr2.injury = 'Questionable';
  assert.deepEqual(plain(model.bestNflLineup(l).starters), ['rb1', 'wr2']);
});

test('NFL best lineup: a bye week projects nothing and IDP flex takes any defender', () => {
  const l = nfl(['DL', 'IDP_FLEX', 'K'], ['dl1', 'lb1', 'k1'], ['db1', 'k2'],
    { dl1: 'DL', lb1: 'LB', db1: 'DB', k1: 'K', k2: 'K' },
    { dl1: 7, lb1: 6, db1: 9, k2: 8 });
  assert.deepEqual(plain(model.bestNflLineup(l).starters), ['dl1', 'db1', 'k2'], 'k1 is on bye');
});

test('lineup solver: any sport, ties broken by `later` past 99.99 points, negative worth still starts', () => {
  const players = { a: { positions: ['X'] }, b: { positions: ['X'] }, c: { positions: ['Y'] } };
  const base = { slots: ['X'], starters: ['a', 'c'], bench: ['b'], players, worth: () => 10 };
  const later = { a: 120, b: 150, c: 200 };
  const plan = model.solveLineup({ ...base, later: (id) => later[id], fits: (slot, p) => slot === 'BN' || p.positions.includes(slot) || slot === 'ANY', openSlot: 'ANY' });
  assert.deepEqual(plain(plan.starters), ['b', 'c'], 'b is worth more later, and the slot past `slots` is ANY');
  const negative = model.solveLineup({ ...base, starters: ['a'], bench: [], worth: () => -2 });
  assert.deepEqual(plain(negative.starters), ['a'], 'a slot never goes empty to dodge a negative projection');
});

test('game state: done, live (on now, or past its start while still to come) or left; nothing without a game', () => {
  const now = Date.parse('2026-10-21T23:30:00Z');
  const at = (start, status) => ({ status, start: Date.parse(start) });
  assert.equal(model.gameState(at('2026-10-21T20:00:00Z', 'complete'), now), 'done');
  assert.equal(model.gameState(at('2026-10-21T23:00:00Z', 'in_game'), now), 'live');
  assert.equal(model.gameState(at('2026-10-21T23:00:00Z', 'pre_game'), now), 'live', 'tipped off before Sleeper says so');
  assert.equal(model.gameState(at('2026-10-22T23:00:00Z', 'pre_game'), now), 'left');
  assert.equal(model.gameState({ status: 'pre_game', start: null }, now), 'left');
  assert.equal(model.gameState(null, now), '');
});

test('side team: NFL names each side plainly, NBA nests it', () => {
  assert.equal(model.sideTeam({ home_team: 'DET', away_team: 'GB' }, 'away_team'), 'GB');
  assert.equal(model.sideTeam({ home_team: { team: 'LAL' } }, 'home_team'), 'LAL');
  assert.equal(model.sideTeam(undefined, 'home_team'), undefined);
});

test('lock check: a starter\'s finished game can be locked until the next tips off, never one played on the bench', () => {
  const games = [score('g1', '2026-10-20', 'LAL', 'GSW', { status: 'complete' }), score('g2', '2026-10-23', 'LAL', 'DEN')];
  const week = { days: model.weekDays(games), gamesByTeam: model.gamesByTeam(games), proj: {}, actual: { p: { g1: 31.5 } } };
  const now = Date.parse('2026-10-21T12:00:00Z');
  const ok = model.lockCheck({ week, locks: {} }, 'p', 'LAL', now);
  assert.equal(ok.error, null);
  assert.equal(ok.current.game.id, 'g1');
  assert.equal(ok.current.actual, 31.5);
  const benched = model.lockCheck({ week, locks: {}, started: () => false }, 'p', 'LAL', now);
  assert.equal(benched.error, 'That game was played on your bench, so it can\'t be locked');
  assert.equal(model.lockCheck({ week, locks: {}, started: () => null }, 'p', 'LAL', now).error, null, 'unseen at tip-off: still offered');
  const late = model.lockCheck({ week, locks: {} }, 'p', 'LAL', Date.parse('2026-10-24T01:00:00Z'));
  assert.equal(late.error, 'That game can no longer be locked');
  assert.equal(model.lockCheck({ week, locks: { p: 'g1' } }, 'p', 'LAL', now).error, 'That game can no longer be locked', 'already locked');
});

// Traded from BKN to NOP after the 22nd: NOP's game on the 20th isn't theirs, BKN's on the 25th no longer is.
function tradedWeek() {
  const games = [
    score('b1', '2026-10-20', 'BKN', 'CHI', { status: 'complete' }), score('n1', '2026-10-20', 'NOP', 'GSW', { status: 'complete' }),
    score('x1', '2026-10-22', 'BKN', 'NOP', { status: 'complete' }),
    score('b2', '2026-10-25', 'BKN', 'BOS'), score('n2', '2026-10-25', 'SAC', 'NOP'),
  ];
  const rows = [
    { player_id: 'p', game_id: 'b1', date: '2026-10-20', team: 'BKN', stats: { sp: 1800, pts: 36.2 } },
    { player_id: 'p', game_id: 'x1', date: '2026-10-22', team: 'BKN', stats: { sp: 1800, pts: 42.1 } },
    { player_id: 'n', game_id: 'n1', date: '2026-10-20', team: 'NOP', stats: {} },
  ];
  const proj = { p: { n2: 33 } };
  return { games, rows, week: { days: model.weekDays(games), gamesByTeam: model.gamesByTeam(games), teamsByDate: model.teamsByDate(rows), proj,
    actual: model.pointsByGame(rows, { pts: 1 }, scoring.scoreStats) } };
}

test('a player traded during the week keeps the games of the team they left, and none of the new team\'s from before', () => {
  const { week, rows } = tradedWeek();
  const played = (team, id) => plain(model.playerDays(week, team, id).filter((d) => d.game).map((d) => [d.game.id, d.home ? 'vs' : '@', d.opponent]));
  assert.deepEqual(played('NOP', 'p'), [['b1', 'vs', 'CHI'], ['x1', 'vs', 'NOP'], ['n2', '@', 'SAC']]);
  assert.deepEqual(played('NOP', 'n'), [['n1', 'vs', 'GSW'], ['x1', '@', 'BKN'], ['n2', '@', 'SAC']], 'a teammate who was there all week');
  assert.deepEqual(played('NOP', 'none'), played('NOP', 'n'), 'no stat rows: the team\'s games');
  const strip = model.weekStrip({ days: week.days, byTeam: week.gamesByTeam, rows, teams: { p: 'NOP', n: 'NOP' }, settings: { pts: 1 }, tiers: null,
    now: Date.parse('2026-10-24T12:00:00Z') }, scoring.scoreStats);
  assert.deepEqual(Object.keys(strip.own), ['p'], 'only the player who moved');
  assert.deepEqual(plain(strip.own.p.states), ['', 'done', '', 'done', '', '', 'left']);
  assert.deepEqual(plain(strip.own.p.games.filter(Boolean).map((g) => g.id)), ['b1', 'x1', 'n2']);
});

test('Optimize never locks a second game for a player already locked, on a traded-away team\'s game or one it can\'t place', () => {
  const now = Date.parse('2026-10-24T12:00:00Z');
  const { week } = tradedWeek();
  const l = (locks, w = week) => ({ slots: ['SF'], starters: ['p'], bench: [], locks, tiers: null, week: w, players: { p: { team: 'NOP', positions: ['SF'] } } });
  assert.deepEqual(plain(model.bestLineup(l({}), now).locks.map((k) => k.game.game.id)), ['x1'], 'with no lock, the later game is offered');
  const locked = model.bestLineup(l({ p: 'b1' }), now);
  assert.deepEqual(plain(locked.locks), []);
  assert.equal(locked.info.p.fixed, 'locked');
  assert.equal(locked.info.p.locked.actual, 36.2, 'the score that counts is the locked one');
  // No stat rows to place the game by: still locked, still nothing to offer.
  const blind = model.bestLineup(l({ p: 'b1' }, { ...week, teamsByDate: {} }), now);
  assert.deepEqual(plain(blind.locks), []);
  assert.equal(blind.info.p.fixed, 'locked');
  assert.ok(model.lockCheck(l({ p: 'b1' }, { ...week, teamsByDate: {} }), 'p', 'NOP', now).error);
});

test('week picks: games played, or each player\'s best or worst game as one game played, skipping games sat out', () => {
  const rows = [
    { player_id: 'a', game_id: 'g1', stats: { sp: 1800, pts: 30 } },
    { player_id: 'a', game_id: 'g2', stats: { sp: 1200, pts: 8 } },
    { player_id: 'a', game_id: 'g3', stats: {} },
    { player_id: 'b', game_id: 'g1', stats: { min: 20, pts: 12 } },
  ];
  const settings = { pts: 1 };
  assert.deepEqual(plain(model.weekPicks(rows, 'played', settings, scoring.scoreStats)), { a: 2, b: 1 });
  assert.deepEqual(plain(model.weekPicks(rows, 'best', settings, scoring.scoreStats).a), { sp: 1800, pts: 30, gp: 1, fpts: 30 });
  assert.equal(model.weekPicks(rows, 'worst', settings, scoring.scoreStats).a.fpts, 8);
});

test('week strip: each team\'s days as done, live or left, its games, and the points of games played in their colors', () => {
  const now = Date.parse('2026-10-21T23:30:00Z');
  const games = [
    score('g1', '2026-10-20', 'LAL', 'GSW', { status: 'complete' }),
    score('g2', '2026-10-21', 'DEN', 'LAL'),
    score('g3', '2026-10-24', 'LAL', 'BOS'),
  ];
  const tiers = { all: [10, 20], positions: {} };
  const rows = [{ player_id: 'p', game_id: 'g1', stats: { sp: 1800, pts: 25 } }, { player_id: 'p', game_id: 'g2', stats: {} }];
  const out = model.weekStrip({ days: model.weekDays(games), byTeam: model.gamesByTeam(games), rows, teams: { p: 'LAL' }, settings: { pts: 1 }, tiers, now }, scoring.scoreStats);
  assert.deepEqual(plain(out.teams.LAL), ['', 'done', 'live', '', '', 'left', '']);
  assert.deepEqual(plain(out.games.LAL[2]), { id: 'g2', home: false, opponent: 'DEN', start: games[1].start_time });
  assert.deepEqual(plain(out.points), { p: { g1: { fpts: 25, tier: 'green' } } }, 'a game sat out scores nothing');
  assert.equal(out.pointsReady, true);
  assert.equal(model.weekStrip({ days: [], byTeam: {}, rows: null, teams: {}, settings: {}, tiers: null, now }, scoring.scoreStats).pointsReady, false, 'stats still loading');
});

test('NFL games: each team\'s game with its clock, the share left and the red zone; the week\'s game days', () => {
  const { games, days } = model.nflGames([
    { game_id: 'a', start_time: 1, status: 'in_game', metadata: { home_team: 'DET', away_team: 'GB', quarter_num: 3, time_remaining: '7:30', home_score: 14, away_score: 10, red_zone: true, possession: 'GB', date_time: '2026-10-25T17:00:00Z' } },
    { game_id: 'b', start_time: 2, status: 'pre_game', metadata: { home_team: 'KC', away_team: 'LV', day: '2026-10-23' } },
    { game_id: 'c', metadata: { home_team: 'SEA' } },
  ]);
  assert.equal(games.DET, games.GB, 'both sides share the game');
  assert.deepEqual(plain(games.DET), { id: 'a', start: 1, status: 'in_game', home: 'DET', away: 'GB', homeScore: 14, awayScore: 10, clock: 'Q3 7:30', left: 0.375, redZone: 'GB' });
  assert.equal(games.KC.clock, 'Live');
  assert.equal(games.KC.left, 1);
  assert.equal(games.SEA, undefined, 'a game needs both sides');
  assert.deepEqual(plain(days), ['2026-10-23', '2026-10-25']);
  assert.equal(model.nflGames([{ metadata: { home_team: 'A', away_team: 'B', quarter_num: 5, time_remaining: '2:00' } }]).games.A.clock, 'OT 2:00');
  assert.equal(model.nflGames([{ metadata: { home_team: 'A', away_team: 'B', quarter_num: 2, quarter: 'Half' } }]).games.A.clock, 'Half');
});

test('NFL week points: the rows\' players (first seen), projections, and points and stats for games played', () => {
  const player = (first, last, position, extra = {}) => ({ first_name: first, last_name: last, position, team: 'DET', ...extra });
  const out = model.nflWeekPoints(
    [{ player_id: 'q', team: 'DET', player: player('Jared', 'Goff', 'QB', { injury_status: 'Questionable' }), stats: { pass_yd: 250 } }, { player_id: 'DET', player: player('Detroit', 'Lions', 'DEF') }],
    [{ player_id: 'q', team: 'DET', player: player('Other', 'Name', 'QB'), stats: { gp: 1, pass_yd: 300 } }, { player_id: 'w', player: player('', '', 'WR'), stats: { gp: 0 } }],
    { pass_yd: 0.04 }, scoring.scoreStats,
  );
  assert.deepEqual(plain(out.players.q), { name: 'Jared Goff', first: 'Jared', last: 'Goff', position: 'QB', positions: ['QB'], team: 'DET', injury: 'Questionable' }, 'the first row seen');
  assert.equal(out.players.DET.name, 'Detroit Lions');
  assert.equal(out.players.w.name, 'w', 'no name: the id');
  assert.deepEqual(plain(out.teamOf), { q: 'DET' });
  assert.deepEqual(plain(out.proj), { q: 10, DET: 0 });
  assert.deepEqual(plain(out.actual), { q: 12 });
  assert.deepEqual(plain(out.stats), { q: { gp: 1, pass_yd: 300 } }, 'games not played left out');
});

test('NFL recent weeks: each week\'s score in its position\'s color, points per game, and where this week\'s games stand', () => {
  const tiers = { all: [5, 15], positions: { QB: [12, 20] } };
  const row = (id, team, stats) => ({ player_id: id, team, opponent: 'X', player: { position: 'QB', fantasy_positions: ['QB'] }, stats });
  const out = model.recentWeeks({
    season: '2026', weeks: [5, 6, 7], current: 7, settings: { pass_td: 4 }, tiers, now: 1000,
    rows: [[row('q', 'DET', { gp: 1, pass_td: 6 })], [row('q', 'DET', { gp: 1, pass_td: 1 }), row('r', 'GB', { gp: 0 })], [row('q', 'DET', { gp: 1, pass_td: 2 })]],
    games: [
      { status: 'in_game', start_time: 900, metadata: { home_team: 'DET', away_team: 'GB' } },
      { status: 'pre_game', start_time: 2000, metadata: { home_team: 'KC', away_team: 'LV' } },
      { status: 'complete', start_time: 100, metadata: { home_team: 'SEA', away_team: 'SF' } },
    ],
  }, scoring.scoreStats);
  assert.deepEqual(plain(out.points.q), {
    5: { fpts: 24, tier: 'green', team: 'DET', opponent: 'X' },
    6: { fpts: 4, tier: 'red', team: 'DET', opponent: 'X' },
    7: { fpts: 8, tier: 'red', team: 'DET', opponent: 'X' },
  });
  assert.equal(out.avg.q, 12);
  assert.equal(out.points.r, undefined, 'a week not played scores nothing');
  assert.deepEqual(plain(out.status), { 7: { DET: 'live', GB: 'live', KC: 'left', LV: 'left', SEA: 'done', SF: 'done' } });
  assert.deepEqual(plain(out.kickoff), { DET: 900, GB: 900, KC: 2000, LV: 2000, SEA: 100, SF: 100 });
  assert.equal(out.sig, `2026|5,6,7|1,2,1|${JSON.stringify(out.status)}`);
  const past = model.recentWeeks({ season: '2026', weeks: [2, 3], current: 7, settings: {}, tiers, now: 1000, rows: [[], []], games: [] }, scoring.scoreStats);
  assert.deepEqual(plain(past.status), {}, 'weeks before this one: no games on');
});

test('admin deltas: what the changed settings add, how far that moves each player in view, per game', () => {
  const stats = {
    a: { fpts: 30, pts: 30, reb: 2, gp: 1 },
    b: { fpts: 29, pts: 29, reb: 2, gp: 1 },
    c: { fpts: 40, pts: 10, reb: 30, gp: 2 },
    off: { fpts: 1, reb: 50, gp: 1 },
    none: null,
  };
  const out = model.adminDeltas({ overrides: { reb: 2 }, league: { pts: 1, reb: 1 }, stats, view: ['a', 'b', 'c', 'none'], base: 'fpts' }, scoring.scoreStats);
  assert.deepEqual(plain(out.points), { a: 2, b: 2, c: 30, off: 50, none: 0 }, 'just the differences, for everyone');
  // Per game: a 30 to 32, b 29 to 31, c (40 + 30) / 2 = 35, up from 20.
  assert.deepEqual(plain(out.shifts), { a: -1, b: -1, c: 2 });
  assert.deepEqual(plain(out.places), { a: [1, 2], b: [2, 3], c: [3, 1] });
  assert.equal(out.tints.c, model.shiftTint(2, 2));
  const none = model.adminDeltas({ overrides: {}, league: { pts: 1 }, stats, view: ['a', 'b'], base: 'fpts' }, scoring.scoreStats);
  assert.deepEqual(plain(none.shifts), { a: 0, b: 0 }, 'nothing moves until a value changes');
});

test('last week: the playoff bracket\'s rounds after its start week, by round type; no bracket, no limit', () => {
  const bracket = [{ r: 1 }, { r: 2 }, { r: 3 }];
  assert.equal(model.lastWeek({ settings: { playoff_week_start: 20, playoff_round_type: 0 } }, bracket), 22);
  assert.equal(model.lastWeek({ settings: { playoff_week_start: 20, playoff_round_type: 1 } }, bracket), 23, 'two-week final');
  assert.equal(model.lastWeek({ settings: { playoff_week_start: 20, playoff_round_type: 2 } }, bracket), 25, 'two weeks a round');
  assert.equal(model.lastWeek({ settings: { playoff_week_start: 20 } }, []), Infinity);
  assert.equal(model.lastWeek({}, bracket), Infinity);
});

test('pick seasons: from this season until its draft is done, then from the next', () => {
  assert.deepEqual(plain(model.pickSeasons({ season: '2026' }, [])), ['2026', '2027', '2028']);
  assert.deepEqual(plain(model.pickSeasons({ season: '2026' }, [{ season: '2026', status: 'complete' }])), ['2027', '2028', '2029']);
  assert.deepEqual(plain(model.pickSeasons({ season: '2026' }, [{ season: '2025', status: 'complete' }], 2)), ['2026', '2027']);
});

test('lineup on the leg: once the draft is done until the league is complete, as Sleeper\'s Team tab saves', () => {
  const statuses = ['pre_draft', 'drafting', 'in_season', 'post_season', 'complete'];
  assert.deepEqual(statuses.map((status) => model.lineupOnLeg({ status })), [false, false, true, true, false]);
});

test('same plan: compares what the dialog shows, not how it was worked out', () => {
  const plan = { starters: ['a'], current: ['b'], changes: [{ id: 'a' }], locks: [], info: { a: 1 } };
  assert.equal(model.samePlan(plan, { ...plan, info: { a: 2 } }), true);
  assert.equal(model.samePlan(plan, { ...plan, locks: [{ id: 'a' }] }), false);
});

test('next team: through the order, a team or a matchup at a time, stopping at the ends', () => {
  const r = (id) => ({ roster_id: id });
  const teams = [[r(3)], [r(1)], [r(2)]];
  assert.equal(model.nextTeam(teams, 1, 1), 2);
  assert.equal(model.nextTeam(teams, 1, -1), 3);
  assert.equal(model.nextTeam(teams, 2, 1), null, 'the last');
  assert.equal(model.nextTeam(teams, 9, 1), null, 'not in the order');
  assert.equal(model.nextTeam([[r(1), r(4)], [r(2), null]], 4, 1), 2, 'matchups by their left team');
});

test('league median: played only in regular-season weeks of leagues that have it, the middle score as an opponent', () => {
  const league = (settings) => ({ settings });
  assert.equal(model.medianOn(league({ league_average_match: 1, playoff_week_start: 15 }), 14), true);
  assert.equal(model.medianOn(league({ league_average_match: 1, playoff_week_start: 15 }), 15), false, 'not in the playoffs');
  assert.equal(model.medianOn(league({ league_average_match: 1 }), 30), true, 'no playoff week set');
  assert.equal(model.medianOn(league({ league_average_match: 0 }), 1), false);
  assert.equal(model.medianOn(null, 1), false);
  assert.equal(model.median([3, 1, 2]), 2);
  assert.equal(model.median([4, 1, 3, 2]), 2.5, 'an even count: the mean of the middle two');
  assert.equal(model.median([NaN, null, 5]), 5, 'only numbers count');
  assert.equal(model.median([]), null);
  assert.deepEqual(plain(model.leagueMedian([{ points: 10, proj: 40 }, { points: null, proj: 20 }, { points: 30, proj: 30 }, { points: 20, proj: 10 }])),
    { points: 15, proj: 25, winners: 2, teams: 4 }, 'a team without points yet counts as 0');
  assert.equal(model.leagueMedian([{ points: null, proj: 20 }, { points: null, proj: 10 }]).points, null, 'no team has points yet');
});

test('median standing: a medallion only while over the median now, by how sure it is', () => {
  const m = { points: 100, proj: 150 };
  assert.equal(model.medianStanding({ points: 90, proj: 200 }, m), null, 'under it now, however good the projection');
  assert.equal(model.medianStanding({ points: null, proj: 200 }, m), null, 'no points yet');
  assert.equal(model.medianStanding({ points: 120, proj: 160 }, { points: null, proj: 150 }), null, 'no median score yet');
  assert.equal(model.medianStanding({ points: 120, proj: 160 }, null), null, 'no median that week');
  assert.equal(model.medianStanding({ points: 110, proj: 140 }, m).tier, 'over', 'over now, but projected under');
  assert.equal(model.medianStanding({ points: 140, proj: 220 }, m).tier, 'likely');
  assert.deepEqual(plain(model.medianStanding({ points: 140, proj: 140 }, { points: 100, proj: 100 })), { chance: 1, tier: 'won' }, 'everything settled');
  assert.equal(model.medianStanding({ points: 100, proj: 100 }, { points: 100, proj: 100 }), null, 'level is not over');
});

test('live reads: every so often while a game is on, else a minute after the next start, else never', () => {
  const now = Date.parse('2026-10-25T20:00:00Z');
  const at = (min, status) => ({ start: now + min * 60e3, status });
  assert.equal(model.nextLiveRead([at(-30, 'in_game'), at(60, 'pre_game')], now, 90e3), now + 90e3);
  assert.equal(model.nextLiveRead([at(-5, 'pre_game')], now, 90e3), now + 90e3, 'past its start: on, whatever the status says');
  assert.equal(model.nextLiveRead([at(-200, 'complete'), at(60, 'pre_game'), at(30, 'pre_game')], now, 90e3), now + 31 * 60e3);
  assert.equal(model.nextLiveRead([at(-200, 'complete')], now, 90e3), null);
  assert.equal(model.nextLiveRead([], now, 90e3), null);
});

// ---- Chopped leagues ----

test('startablePositions: the positions a league has a starting slot for, null when anyone can start', () => {
  assert.deepEqual(plain(model.startablePositions(['QB', 'RB', 'RB', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'BN', 'BN'])), ['QB', 'RB', 'WR', 'TE'], 'no K, no DEF');
  assert.deepEqual(plain(model.startablePositions(['QB', 'K', 'DEF', 'IDP_FLEX', 'BN'])), ['QB', 'K', 'DEF', 'DL', 'LB', 'DB']);
  assert.deepEqual(plain(model.startablePositions(['REC_FLEX', 'WRRB_FLEX'])), ['WR', 'TE', 'RB']);
  assert.equal(model.startablePositions(['PG', 'G', 'UTIL', 'BN']), null, 'a UTIL slot starts anyone');
  assert.equal(model.startablePositions(['BN', 'BN']), null);
  assert.equal(model.startablePositions(undefined), null);
});

test('isChopped: Sleeper\'s guillotine type only', () => {
  assert.equal(model.isChopped({ settings: { type: 3 } }), true);
  assert.equal(model.isChopped({ settings: { type: 2 } }), false);
  assert.equal(model.isChopped(null), false);
});

test('safeChances: the likely last team is least safe; settled scores decide it', () => {
  const [low, mid, high] = model.safeChances([{ points: 70, proj: 70 }, { points: 60, proj: 95 }, { points: 0, proj: 120 }]);
  assert.ok(low < 0.2, `settled at 70 below two teams projected over 95: ${low}`);
  assert.ok(mid > 0.85 && high > 0.85 && low < mid && low < high, `${mid} ${high}`);
  assert.deepEqual(plain(model.safeChances([{ points: 80, proj: 80 }, { points: 90, proj: 90 }])), [0, 1]);
  assert.deepEqual(plain(model.safeChances([{ points: 80, proj: 80 }, { points: 80, proj: 80 }, { points: 90, proj: 90 }])), [0.5, 0.5, 1], 'a tie for last');
  for (const p of model.safeChances([{ points: null, proj: 0 }, { points: null, proj: 0 }])) assert.ok(Number.isFinite(p));
});

test('chopBlock: worst first by live projection, the last in the chop zone and three in danger', () => {
  const teams = [100, 90, 80, 70, 60, 120].map((proj, i) => ({ rosterId: i + 1, points: null, proj }));
  const block = model.chopBlock(teams);
  assert.deepEqual(block.map((t) => t.rosterId), [5, 4, 3, 2, 1, 6]);
  assert.deepEqual(block.map((t) => t.rank), [6, 5, 4, 3, 2, 1]);
  assert.deepEqual(block.map((t) => t.zone), ['chop', 'danger', 'danger', 'danger', 'safe', 'safe']);
  assert.deepEqual(model.chopBlock(teams.slice(0, 3)).map((t) => t.zone), ['chop', 'danger', 'safe'], 'the best team is never in danger');
  assert.deepEqual(model.chopBlock(teams.slice(0, 1)).map((t) => t.zone), ['safe'], 'the last one standing');
});

test('graveyard: chopped teams latest first, FAAB left and points per week played', () => {
  const league = { settings: { start_week: 1, last_scored_leg: 6, waiver_budget: 1000 } };
  const rosters = [
    { roster_id: 1, settings: { fpts: 600, fpts_decimal: 0, waiver_budget_used: 100 } },
    { roster_id: 2, settings: { eliminated: 2, fpts: 150, fpts_decimal: 50, waiver_budget_used: 0 } },
    { roster_id: 3, settings: { eliminated: 5, fpts: 500, fpts_decimal: 0, waiver_budget_used: 352 } },
  ];
  assert.deepEqual(plain(model.graveyard(league, rosters).map((d) => [d.roster.roster_id, d.week, d.faab, d.avg])), [[3, 5, 648, 100], [2, 2, 1000, 75.25]]);
  assert.deepEqual(plain(model.chopTeamStats(league, rosters[0])), { avg: 100, faab: 900 }, 'an active team: through the last week scored');
});

test('graveyard: a halo for a chopped team that scored better than the league a week, horns otherwise', () => {
  const league = { settings: { start_week: 1, last_scored_leg: 4, waiver_budget: 100 } };
  const rosters = [
    { roster_id: 1, settings: { fpts: 400 } },
    { roster_id: 2, settings: { eliminated: 3, fpts: 330 } },
    { roster_id: 3, settings: { eliminated: 2, fpts: 150 } },
  ];
  // 880 points over 4 + 3 + 2 weeks: 97.78 a week. 110 beats it; 75 doesn't.
  assert.equal(Math.round(model.chopLeagueAvg(league, rosters) * 100) / 100, 97.78);
  assert.deepEqual(plain(model.graveyard(league, rosters).map((d) => [d.roster.roster_id, d.angel])), [[2, true], [3, false]]);
});


test('solveLineup: at equal worth, a player with a game takes the slot of one with none, however good the idle one is later', () => {
  const players = { luka: { positions: ['PG'] }, tre: { positions: ['PG', 'SG'] }, hen: { positions: ['C', 'PF'] } };
  const base = { slots: ['PG', 'UTIL'], starters: ['luka', 'tre'], bench: ['hen'], players, worth: (id) => (id === 'tre' ? 20 : 0), later: (id) => (id === 'luka' ? 50 : 0) };
  assert.deepEqual([...model.solveLineup(base).starters], ['luka', 'tre'], 'without a game to play, nobody moves');
  const plan = model.solveLineup({ ...base, plays: (id) => id !== 'luka' });
  assert.deepEqual([...plan.starters], ['tre', 'hen']);
  assert.deepEqual([...plan.changes.map((c) => `${c.id} ${c.from}->${c.to}`)], ['tre UTIL->PG', 'hen BN->UTIL', 'luka PG->BN']);
});

test('autosub options: the slot fits, neither game has kicked off, and the sub starts no earlier', () => {
  const players = { rb: { positions: ['RB'] }, wr: { positions: ['WR'] }, qb: { positions: ['QB'] } };
  const games = {
    st: { start: 100, kickedOff: false },
    late: { start: 200, kickedOff: false },
    early: { start: 50, kickedOff: false },
    live: { start: 10, kickedOff: true },
    fa: null,
    wr: { start: 100, kickedOff: false },
    qb: { start: 100, kickedOff: false },
  };
  const l = (bench, settings = {}, starterGame = 'st', slot = 'RB') => ({
    slots: [slot], starters: ['st'], bench, players: { late: players.rb, early: players.rb, live: players.rb, fa: players.rb, wr: players.wr, qb: players.qb },
    settings: { max_subs: 1, sub_start_time_eligibility: 1, ...settings }, game: (id) => games[id === 'st' ? starterGame : id],
  });
  const opts = (x, subs = {}) => plain(model.autosubOptions('st', x, subs, x.game));
  assert.deepEqual(opts(l(['late', 'early', 'live', 'fa', 'wr'])), ['late'], 'later only: not earlier, not under way, not a bye, not a WR');
  assert.deepEqual(opts(l(['late', 'early'], { sub_start_time_eligibility: 0 })), ['late', 'early'], 'with the rule off, any start');
  assert.deepEqual(opts(l(['wr', 'qb'], {}, 'st', 'FLEX')), ['wr'], 'a flex takes its positions');
  assert.deepEqual(opts(l(['early'], {}, 'fa')), ['early'], 'a starter on a bye has no start to beat');
  assert.deepEqual(opts(l(['late'], {}, 'live')), [], 'the starter has kicked off');
  assert.deepEqual(opts(l(['late'], { max_subs: 0 })), [], 'the league allows none');
  assert.deepEqual(opts(l(['late']), { other: 'late' }), [], 'the limit is used up');
  assert.deepEqual(opts(l(['late']), { st: 'early' }), ['late'], "the starter's own sub can be changed at the limit");
  assert.deepEqual(plain(model.autosubOptions('zz', l(['late']), {}, l(['late']).game)), [], 'not a starter');
  const two = l(['late', 'early'], { max_subs: 2, sub_start_time_eligibility: 0 });
  assert.deepEqual(plain(model.autosubOptions('st', two, { other: 'late' }, two.game)), ['early'], "another starter's sub is taken");
});

test('autosub subs: set, cleared, and kept only while the starter starts and the sub sits', () => {
  assert.deepEqual(plain(model.withAutosub(undefined, 'a', 'b')), { a: 'b' });
  assert.deepEqual(plain(model.withAutosub({ a: 'b' }, 'a', null)), {});
  assert.deepEqual(plain(model.withAutosub({ a: 'b' }, 'c', 'd')), { a: 'b', c: 'd' });
  assert.deepEqual(plain(model.liveSubs({ a: 'b', c: 'd', e: 'f' }, ['a', 'e'], ['b', 'x'])), { a: 'b' });
  assert.deepEqual(plain(model.liveSubs(null, ['a'], ['b'])), {});
});

test('autosub options follow the league cap: 0 to 3 subs a week', () => {
  const rb = { positions: ['RB'] };
  const game = () => ({ start: 100, kickedOff: false });
  const l = (max_subs) => ({ slots: ['RB', 'RB', 'RB', 'RB'], starters: ['a', 'b', 'c', 'd'], bench: ['x', 'y', 'z', 'w'], players: { x: rb, y: rb, z: rb, w: rb }, settings: { max_subs } });
  const opts = (max, subs, starter = 'd') => plain(model.autosubOptions(starter, l(max), subs, game));
  assert.deepEqual(opts(0, {}), []);
  for (const max of [1, 2, 3]) {
    const used = Object.fromEntries(['a', 'b', 'c'].slice(0, max).map((s, i) => [s, ['x', 'y', 'z'][i]]));
    const open = Object.fromEntries(Object.entries(used).slice(0, max - 1));
    assert.deepEqual(opts(max, used), [], `${max} used of ${max}`);
    assert.equal(opts(max, open).length, 4 - (max - 1), `${max - 1} used of ${max}: only the unclaimed bench`);
    assert.equal(opts(max, used, 'a').length, 4 - (max - 1), 'a starter with a sub can change it');
  }
});

test('standings rows carry PF, PA, Max PF and waiver, and sort by any column with rank breaking ties', () => {
  const league = { settings: { waiver_budget: 100 } };
  const r = (id, st) => ({ roster_id: id, settings: st });
  const rosters = [
    r(1, { wins: 2, losses: 0, fpts: 700, fpts_decimal: 50, fpts_against: 600, ppts: 800, ppts_decimal: 25, waiver_position: 3, waiver_budget_used: 10 }),
    r(2, { wins: 1, losses: 1, fpts: 650, fpts_against: 640, ppts: 900, waiver_position: 1 }),
    r(3, { wins: 0, losses: 2, fpts: 650, fpts_against: 700, ppts: 700, waiver_position: 2 }),
  ];
  const rows = model.standingsRows(league, rosters, { 1: 1, 2: 2, 3: 3 });
  assert.deepEqual(plain(rows[0]), { roster: rosters[0], rank: 1, wins: 2, losses: 0, ties: 0, pf: 700.5, pa: 600, maxPf: 800.25, waiver: 3, faab: 90 });
  const ids = (key, dir) => plain(model.sortStandings(rows, key, dir).map((x) => x.roster.roster_id));
  assert.deepEqual(ids('rank', 1), [1, 2, 3]);
  assert.deepEqual(ids('maxPf', -1), [2, 1, 3]);
  assert.deepEqual(ids('pf', -1), [1, 2, 3], 'equal points fall back to rank');
  assert.deepEqual(ids('pa', 1), [1, 2, 3]);
  assert.deepEqual(ids('waiver', 1), [2, 3, 1]);
  assert.deepEqual(ids('record', -1), [1, 2, 3]);
  assert.deepEqual(ids('rank', -1), [3, 2, 1]);
});

test('formBars buckets recent scores and places the lock and projection marks', () => {
  const { formBars } = model;
  const bars = formBars([10, 12, 20, 30, 30, 30], [30, 18], 4);
  assert.deepEqual([...bars.counts], [2, 0, 1, 3]);
  assert.deepEqual([...bars.at], [3, 1]);
  assert.equal(bars.n, 6);
  assert.equal(bars.mean, 22);
  // A mark outside the range stretches it instead of falling off.
  const wide = formBars([10, 20], [40, null], 4);
  assert.equal(wide.hi, 40);
  assert.deepEqual([...wide.at], [3, null]);
  assert.equal(formBars([], [5]), null);
  // Identical scores still get a range to sit in.
  assert.equal(formBars([7, 7, 7], [], 4).counts.reduce((a, b) => a + b), 3);
});

test('a trade splits into what each team gets, players and picks, from either pick format', () => {
  const trade = {
    roster_ids: [5, 10], adds: { 1974: 10, 2086: 5 },
    draft_picks: ['5,2026,1,10,5', { round: 3, season: '2026', roster_id: 10, owner_id: 5, previous_owner_id: 10 }],
  };
  const [five, ten] = plain(model.tradeSides(trade));
  assert.deepEqual(five, { rosterId: 5, players: ['2086'], picks: [{ original: 10, season: '2026', round: 3, to: 5, from: 10 }] });
  assert.deepEqual(ten, { rosterId: 10, players: ['1974'], picks: [{ original: 5, season: '2026', round: 1, to: 10, from: 5 }] });
});

test('a traded pick became the player its original team\'s slot drafted in that round', () => {
  const board = {
    slotToRoster: { 1: 7, 2: 5, 3: 9 },
    picks: [
      { round: 1, draft_slot: 2, pick_no: 2, player_id: '4882', roster_id: 10, picked_by: 'u10' },
      { round: 2, draft_slot: 2, pick_no: 5, player_id: '4900', roster_id: 5, picked_by: 'u5' },
      { round: 2, draft_slot: 3, pick_no: 6, player_id: null, roster_id: 9 },
    ],
  };
  const pick = (round, original) => ({ original, season: '2026', round, to: 10, from: original });
  assert.deepEqual(plain(model.pickBecame(pick(1, 5), board)), { playerId: '4882', pickNo: 2, label: '1.02', rosterId: 10, pickedBy: 'u10' });
  assert.equal(model.pickBecame(pick(2, 5), board).label, '2.02');
  assert.equal(model.pickBecame(pick(2, 9), board), null, 'a slot that has not picked yet');
  assert.equal(model.pickBecame(pick(1, 4), board), null, 'a team with no slot');
});

test('best lineup: a slot\'s open value is worked out for the slot the plan ends on', () => {
  // A first pass has walt at G (his finished 38.9 counts) and kel at F. luka's 57.05 on the bench
  // then makes walt's score not worth keeping, so the plan ends on jaq at G instead.
  const l = optimizerLineup(['G', 'F'], ['luka', 'walt'], ['kel', 'jaq'],
    { luka: ['PG'], walt: ['SF', 'SG'], kel: ['PF', 'SF'], jaq: ['PF', 'SF', 'SG'] }, {
      luka: [['l1', '2026-10-20', 'complete', 50, 41.5], ['l2', '2026-10-23', 'pre_game', 57.05]],
      walt: [['w1', '2026-10-20', 'complete', 25, 38.9], ['w2', '2026-10-23', 'pre_game', 25.18]],
      kel: [['k1', '2026-10-22', 'pre_game', 25.41]],
      jaq: [['j1', '2026-10-22', 'pre_game', 24.45]],
    });
  const plan = model.bestLineup(l, OPT_NOW);
  assert.deepEqual(plain(plan.starters), ['jaq', 'kel']);
  const open = (id) => [plan.info[id].open, plan.info[id].openBy, plan.info[id].openGame.game.id];
  assert.deepEqual(open('jaq'), [57.05, 'luka', 'l2'], 'G is open to luka, on the bench');
  assert.deepEqual(open('kel'), [25.41, null, 'k1'], 'luka can\'t play F, and walt\'s 25.18 is less than kel\'s own game');
  assert.deepEqual(open('walt'), [25.18, null, 'w2'], 'off the lineup, a player\'s own best game');
});

test('playoffWeek: the round a week belongs to, from the league\'s playoff rules', () => {
  const lg = (settings) => ({ settings: { playoff_week_start: 15, playoff_teams: 6, playoff_round_type: 0, ...settings } });
  const names = (league, weeks) => weeks.map((w) => model.playoffWeek(league, w)?.name ?? null);
  assert.deepEqual(names(lg(), [14, 15, 16, 17, 18]), [null, 'Quarterfinals', 'Semifinals', 'Final', null]);
  assert.deepEqual({ ...model.playoffWeek(lg(), 16) }, { round: 2, rounds: 3, name: 'Semifinals' });
  assert.deepEqual(names(lg({ playoff_teams: 4 }), [15, 16, 17]), ['Semifinals', 'Final', null]);
  assert.deepEqual(names(lg({ playoff_teams: 12 }), [15, 16, 17, 18]), ['Round 1', 'Quarterfinals', 'Semifinals', 'Final'], 'byes fill the bracket: four rounds');
  assert.deepEqual(names(lg({ playoff_round_type: 1 }), [15, 16, 17, 18, 19]), ['Quarterfinals', 'Semifinals', 'Final', 'Final', null], 'two-week final');
  assert.deepEqual(names(lg({ playoff_round_type: 2, playoff_teams: 4 }), [15, 16, 17, 18, 19]), ['Semifinals', 'Semifinals', 'Final', 'Final', null], 'two weeks a round');
  assert.deepEqual({ ...model.playoffWeek(lg({ playoff_teams: 0 }), 20) }, { round: null, rounds: null, name: '' }, 'rounds unknown: still a playoff week');
  assert.equal(model.playoffWeek(lg({ playoff_week_start: 0 }), 20), null, 'no playoffs');
  assert.equal(model.playoffWeek(lg({ type: 3 }), 15), null, 'a chopped league has none');
  assert.equal(model.playoffWeek(null, 15), null);
  assert.equal(model.playoffWeek(lg(), null), null);
});
