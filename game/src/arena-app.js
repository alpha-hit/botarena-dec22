// BotArena app: five screens, all driven by the real sealed-bid engine.
// Arena (live duel) · Replay (from seed, why won/lost) · Leaderboard
// (round-robin) · Version comparison · Developer (bot interface, JSON
// export/import). URL params ?screen=replay&step=37 open a screen mid-duel.
import {
  DUEL_RULES, runDuel, flattenDuelRounds, explainRoundOutcome,
} from './sealed-bid-duel-engine.js';
import {
  allBuiltinBots, leaderboardBots, findBotById, describeBuiltinBotStrategies,
} from './builtin-bots.js';
import { runRoundRobinLeaderboard, compareBotVersions } from './leaderboard-and-version-compare.js';
import {
  BOT_INTERFACE_SOURCE, exportDuelLogAsJson, downloadDuelLogJson,
  importDuelLogFromJson, makeCustomBotFromParameters,
} from './developer-bot-interface-and-log-io.js';

const $ = (id) => document.getElementById(id);
const bots = [...allBuiltinBots];
const nameOf = (id) => (bots.find((b) => b.id === id) || {}).name || id;
const botOf = (id) => findBotById(bots, id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- shared rendering ----------
function seedHashBanner(el, log, extra) {
  el.innerHTML =
    '<span><span class="label">SEED</span><br><span class="value">' + esc(log.seed) + '</span></span>' +
    '<span><span class="label">DUEL-LOG HASH</span><br><span class="value">' + esc(log.hash) + '</span></span>' +
    '<span class="sub">' + esc(nameOf(log.botOneId)) + ' vs ' + esc(nameOf(log.botTwoId)) +
    ' · same seed + same bots = identical log<br>' + esc(extra || '') + '</span>';
}

function bidText(bid, valid, note) {
  if (bid === null) return '<span class="pass">pass</span>';
  return valid ? 'bid ' + bid : '<span class="pass">bid ' + bid + ' (' + esc(note) + ')</span>';
}

// Cumulative duel totals after `step` revealed rounds (both playings).
function totalsAfterStep(log, step) {
  const totals = { [log.botOneId]: 0, [log.botTwoId]: 0 };
  flattenDuelRounds(log).slice(0, step).forEach((r) => {
    if (r.winnerBotId) totals[r.winnerBotId] += r.profit;
  });
  return totals;
}

// Orders won by each bot after `step` revealed rounds (nobody counts for
// neither), shown beside the totals so a replay reader can see whether a
// lead came from volume or from a few fat orders.
function ordersWonAfterStep(log, step) {
  const won = { [log.botOneId]: 0, [log.botTwoId]: 0 };
  flattenDuelRounds(log).slice(0, step).forEach((r) => {
    if (r.winnerBotId) won[r.winnerBotId]++;
  });
  return won;
}

// The bid ladder: one horizontal scale from cost (left, excluded) to the
// ceiling (right, included), with a marker for each sealed bid. The
// winning marker is filled green, a losing valid bid is hollow, and a
// pass or invalid bid is greyed at the edge it failed. Reading left to
// right is reading cheapest to dearest, so the winner is always the
// leftmost valid marker — the whole discipline in one glance.
function bidLadderHtml(r) {
  const span = Math.max(1, r.ceiling - r.cost);
  const place = (bid) => {
    if (bid === null) return null;
    const pct = ((bid - r.cost) / span) * 100;
    return Math.max(0, Math.min(100, pct)).toFixed(1);
  };
  const marker = (seat, bid, valid) => {
    const left = place(bid);
    if (left === null)
      return '<span class="ladder-pass ladder-pass-' + seat.toLowerCase() + '">' +
        seat + ' pass</span>';
    const cls = r.winnerSeat === seat ? 'ladder-win' : valid ? 'ladder-lose' : 'ladder-invalid';
    return '<span class="ladder-marker ladder-seat-' + seat.toLowerCase() + ' ' + cls +
      '" style="left:' + left + '%" title="Seat ' +
      seat + ' bid ' + bid + '">' + seat + ' ' + bid + '</span>';
  };
  const windowNote = r.ceiling <= r.cost
    ? 'no valid window: ceiling ≤ cost'
    : 'valid ' + (r.cost + 1) + '–' + r.ceiling + ' · leftmost valid marker wins';
  return '<div class="bid-ladder" aria-label="Bid ladder from cost ' + r.cost +
    ' to ceiling ' + r.ceiling + '">' +
    '<div class="ladder-track">' + marker('A', r.bidA, r.validA) + marker('B', r.bidB, r.validB) + '</div>' +
    '<div class="ladder-scale"><span>cost ' + r.cost + ' (excluded)</span><span>' + windowNote +
    '</span><span>ceiling ' + r.ceiling + '</span></div></div>';
}

function roundTableHtml(log, step, clickable) {
  const rounds = flattenDuelRounds(log);
  let html = '<table><tr><th>Playing · order</th><th>Size</th><th>Ceiling</th><th>Cost</th>' +
    '<th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Profit</th><th>Cap A/B</th><th>Score A/B</th></tr>';
  rounds.forEach((r, i) => {
    if (i >= step && !clickable) return;
    const cls = [i === step - 1 ? 'current' : '', clickable ? 'clickable' : ''].join(' ');
    html += '<tr class="' + cls + '"' + (clickable ? ' data-step="' + (i + 1) + '"' : '') + '>' +
      '<td>P' + r.playing + ' · #' + r.number + ' <span class="hint">' + esc(nameOf(r.seatABotId)) + ' (A) vs ' +
      esc(nameOf(r.seatBBotId)) + ' (B)</span></td>' +
      '<td>' + r.size + '</td><td>' + r.ceiling + '</td><td>' + r.cost + '</td>' +
      '<td>' + bidText(r.bidA, r.validA, r.noteA) + '</td>' +
      '<td>' + bidText(r.bidB, r.validB, r.noteB) + '</td>' +
      '<td class="win">' + (r.winnerBotId ? esc(nameOf(r.winnerBotId)) : '<span class="pass">nobody</span>') + '</td>' +
      '<td>' + (r.winnerBotId ? '+' + r.profit : '0') + '</td>' +
      '<td>' + r.capacityAfterA + '/' + r.capacityAfterB + '</td>' +
      '<td>' + r.scoreAfterA + '/' + r.scoreAfterB + '</td></tr>';
  });
  return html + '</table>';
}

function orderCardHtml(log, step) {
  const rounds = flattenDuelRounds(log);
  if (step === 0)
    return '<div class="order-title">READY</div><p>30 orders, played twice with seats swapped.<br>' +
      'Step forward or press Play. Seat A wins ties.</p>';
  const r = rounds[step - 1];
  const verdict = r.winnerBotId
    ? esc(nameOf(r.winnerBotId)) + ' wins +' + r.profit
    : 'Nobody wins this order';
  return '<div class="order-title">PLAYING ' + r.playing + ' OF 2 · ORDER ' + r.number + ' OF 30</div>' +
    '<div class="order-nums">' +
    '<div><div class="num">' + r.size + '</div><div class="num-label">SIZE (UNITS)</div></div>' +
    '<div><div class="num">' + r.ceiling + '</div><div class="num-label">CEILING</div></div>' +
    '<div><div class="num">' + r.cost + '</div><div class="num-label">COST 3×' + r.size + '</div></div></div>' +
    '<div class="verdict">' + verdict + '</div>' +
    bidLadderHtml(r) +
    '<div class="hint">valid bid: integer &gt; ' + r.cost + ' and ≤ ' + r.ceiling + ' · lowest wins · Seat A wins ties</div>';
}

function botCardHtml(log, step, seat) {
  const rounds = flattenDuelRounds(log);
  const r = step > 0 ? rounds[step - 1] : null;
  const playing = r ? r.playing : 1;
  const botId = seat === 'A'
    ? (playing === 1 ? log.botOneId : log.botTwoId)
    : (playing === 1 ? log.botTwoId : log.botOneId);
  const bot = botOf(botId);
  const capacity = r ? (seat === 'A' ? r.capacityAfterA : r.capacityAfterB) : DUEL_RULES.startingCapacity;
  const playingScore = r ? (seat === 'A' ? r.scoreAfterA : r.scoreAfterB) : 0;
  const total = totalsAfterStep(log, step)[botId];
  const bid = r ? (seat === 'A' ? r.bidA : r.bidB) : null;
  const valid = r ? (seat === 'A' ? r.validA : r.validB) : false;
  const note = r ? (seat === 'A' ? r.noteA : r.noteB) : '';
  const isWinner = r && r.winnerSeat === seat;
  return '<div class="seat">SEAT ' + seat + (seat === 'A' ? ' · WINS TIES' : '') + ' · PLAYING ' + playing + '</div>' +
    '<div class="name" style="color:' + bot.colour + '">' + esc(bot.name) + '</div>' +
    '<div class="tagline">' + esc(bot.tagline) + '</div>' +
    '<div class="big-score">' + total + '</div><div class="score-label">DUEL TOTAL SO FAR (' + playingScore + ' THIS PLAYING)</div>' +
    '<div class="capacity-bar"><div class="capacity-fill" style="width:' +
    Math.round((capacity / DUEL_RULES.startingCapacity) * 100) + '%"></div></div>' +
    '<div class="capacity-text">capacity left <strong>' + capacity + ' / 24</strong></div>' +
    '<div class="bid">' + (r ? bidText(bid, valid, note) : '—') + (isWinner ? ' 🏆' : '') + '</div>';
}

// ---------- screen switching ----------
function showScreen(name) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.screen === name));
}
$('tabs').addEventListener('click', (e) => {
  if (e.target.dataset.screen) showScreen(e.target.dataset.screen);
});

function fillBotSelect(el, selectedId) {
  el.innerHTML = bots.map((b) =>
    '<option value="' + b.id + '"' + (b.id === selectedId ? ' selected' : '') + '>' +
    esc(b.name) + ' — ' + esc(b.tagline) + '</option>').join('');
}

// ---------- 1 · Arena ----------
const arena = { log: null, step: 0, timer: null };
function arenaRender() {
  const { log, step } = arena;
  seedHashBanner($('arena-seed-hash'), log,
    step >= 60 ? 'duel finished: ' + (log.winnerBotId ? nameOf(log.winnerBotId) + ' wins ' +
      log.totals[log.botOneId] + '–' + log.totals[log.botTwoId] : 'draw ' + log.totals[log.botOneId] + '–' + log.totals[log.botTwoId])
      : 'live duel in progress');
  $('arena-card-a').innerHTML = botCardHtml(log, step, 'A');
  $('arena-card-b').innerHTML = botCardHtml(log, step, 'B');
  const rounds = flattenDuelRounds(log);
  const r = step > 0 ? rounds[step - 1] : null;
  $('arena-card-a').classList.toggle('winner', !!(r && r.winnerSeat === 'A'));
  $('arena-card-b').classList.toggle('winner', !!(r && r.winnerSeat === 'B'));
  $('arena-card-a').style.borderTopColor = botOf(r ? r.seatABotId : log.botOneId).colour;
  $('arena-card-b').style.borderTopColor = botOf(r ? r.seatBBotId : log.botTwoId).colour;
  $('arena-order').innerHTML = orderCardHtml(log, step);
  $('arena-why').innerHTML = r
    ? '<strong>Why:</strong> ' + esc(explainRoundOutcome(r, nameOf))
    : '<strong>Sealed bids:</strong> both bots bid hidden; lowest valid bid wins, Seat A wins ties. ' +
      'After 30 orders the seats swap and the same orders play again.';
  $('arena-log').innerHTML = step ? roundTableHtml(log, step, false) : '<p class="hint">No orders revealed yet.</p>';
  $('arena-progress').textContent = 'order ' + step + ' / 60';
  $('arena-play').textContent = arena.timer ? '⏸ Pause' : '▶ Play';
  const logEl = $('arena-log');
  logEl.scrollTop = logEl.scrollHeight;
}
function arenaNewDuel(step) {
  arenaStop();
  arena.log = runDuel(botOf($('arena-bot-a').value), botOf($('arena-bot-b').value), $('arena-seed').value.trim() || '1');
  arena.step = Math.max(0, Math.min(60, step || 0));
  arenaRender();
}
function arenaStop() { if (arena.timer) { clearInterval(arena.timer); arena.timer = null; } }
$('arena-new').addEventListener('click', () => arenaNewDuel(0));
$('arena-fwd').addEventListener('click', () => { arenaStop(); arena.step = Math.min(60, arena.step + 1); arenaRender(); });
$('arena-back').addEventListener('click', () => { arenaStop(); arena.step = Math.max(0, arena.step - 1); arenaRender(); });
$('arena-play').addEventListener('click', () => {
  if (arena.timer) { arenaStop(); arenaRender(); return; }
  if (arena.step >= 60) arena.step = 0;
  arena.timer = setInterval(() => {
    arena.step++;
    if (arena.step >= 60) arenaStop();
    arenaRender();
  }, 650);
  arenaRender();
});

// ---------- 2 · Replay ----------
const replay = { log: null, step: 0 };
function replayRender() {
  const { log, step } = replay;
  seedHashBanner($('replay-seed-hash'), log, 'replay — deterministic from seed');
  $('replay-order').innerHTML = orderCardHtml(log, step);
  const rounds = flattenDuelRounds(log);
  const r = step > 0 ? rounds[step - 1] : null;
  $('replay-why').innerHTML = r
    ? '<strong>Why this order was ' + (r.winnerBotId ? 'won' : 'lost by both') + ':</strong> ' +
      esc(explainRoundOutcome(r, nameOf)) +
      '<br><span class="hint">Capacity after: Seat A ' + r.capacityAfterA + ', Seat B ' + r.capacityAfterB +
      ' · playing score A ' + r.scoreAfterA + ' – B ' + r.scoreAfterB + '</span>'
    : '<strong>Replay from seed ' + esc(log.seed) + ':</strong> step through all 60 orders (30, seats swapped, 30 again). ' +
      'Re-running this seed with these bots always yields hash ' + esc(log.hash) + '.';
  const totals = totalsAfterStep(log, step);
  const won = ordersWonAfterStep(log, step);
  $('replay-totals').innerHTML = '<h3>Duel totals at this point</h3><p style="font-size:22px;margin:4px 0">' +
    esc(nameOf(log.botOneId)) + ' <strong>' + totals[log.botOneId] + '</strong> — <strong>' +
    totals[log.botTwoId] + '</strong> ' + esc(nameOf(log.botTwoId)) + '</p>' +
    '<p class="hint">Orders won so far: ' + esc(nameOf(log.botOneId)) + ' ' + won[log.botOneId] +
    ' · ' + esc(nameOf(log.botTwoId)) + ' ' + won[log.botTwoId] + ' of ' + step + ' revealed</p>' +
    '<p class="hint">Final: ' + log.totals[log.botOneId] + '–' + log.totals[log.botTwoId] + ' · ' +
    (log.winnerBotId ? esc(nameOf(log.winnerBotId)) + ' wins the duel' : 'draw') + '</p>';
  $('replay-log').innerHTML = roundTableHtml(log, step, true);
  $('replay-slider').value = step;
  $('replay-progress').textContent = 'order ' + step + ' / 60';
  const current = $('replay-log').querySelector('tr.current');
  if (current) current.scrollIntoView({ block: 'center' });
}
function replayLoad(step) {
  replay.log = runDuel(botOf($('replay-bot-a').value), botOf($('replay-bot-b').value), $('replay-seed').value.trim() || '1');
  replay.step = Math.max(0, Math.min(60, step || 0));
  replayRender();
}
$('replay-load').addEventListener('click', () => replayLoad(0));
$('replay-fwd').addEventListener('click', () => { replay.step = Math.min(60, replay.step + 1); replayRender(); });
$('replay-back').addEventListener('click', () => { replay.step = Math.max(0, replay.step - 1); replayRender(); });
$('replay-slider').addEventListener('input', (e) => { replay.step = Number(e.target.value); replayRender(); });
$('replay-log').addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-step]');
  if (row) { replay.step = Number(row.dataset.step); replayRender(); }
});

// ---------- 3 · Leaderboard ----------
function leagueRender() {
  const { rows, matches, baseSeed, verdict } = runRoundRobinLeaderboard(leaderboardBots, $('league-seed').value.trim() || '1');
  $('league-note').textContent = verdict + ' Base seed ' + baseSeed +
    ' · 12 duels · each duel = 30 orders × 2 playings, seats swapped';
  $('league-table').innerHTML =
    '<table><tr><th>#</th><th>Bot</th><th>Played</th><th>Wins</th><th>Draws</th><th>Losses</th><th>Points (3/1/0)</th><th>Average score</th></tr>' +
    rows.map((r, i) => '<tr class="' + (i === 0 ? 'league-1' : '') + '"><td>' + (i + 1) + '</td><td>' +
      esc(r.name) + '</td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' + r.draws + '</td><td>' +
      r.losses + '</td><td>' + r.points + '</td><td>' + r.averageScore.toFixed(1) + '</td></tr>').join('') + '</table>';
  $('league-matches').innerHTML =
    '<table><tr><th>Seed</th><th>Seat A first</th><th>Score</th><th>Seat B first</th><th>Winner</th><th>Log hash</th></tr>' +
    matches.map((m) => '<tr><td>' + esc(m.seed) + '</td><td>' + esc(m.firstName) + '</td><td><strong>' +
      m.scoreFirst + '–' + m.scoreSecond + '</strong></td><td>' + esc(m.secondName) + '</td><td class="win">' +
      (m.winnerId ? esc(nameOf(m.winnerId)) : 'draw') + '</td><td><code>' + esc(m.hash) + '</code></td></tr>').join('') + '</table>';
}
$('league-run').addEventListener('click', leagueRender);

// ---------- 4 · Version comparison ----------
function compareRender() {
  const versionX = botOf($('compare-x').value);
  const versionY = botOf($('compare-y').value);
  const opponents = leaderboardBots.filter((b) => b.id !== versionX.id && b.id !== versionY.id).slice(0, 3);
  while (opponents.length < 3) opponents.push(leaderboardBots[opponents.length]);
  const result = compareBotVersions(versionX, versionY, opponents, $('compare-seed').value.trim() || '1');
  const sign = (n) => (n > 0 ? '+' + n : String(n));
  $('compare-summary').innerHTML = '<div class="compare-summary">' +
    '<div class="card"><div class="hint">VERSION X · ' + esc(versionX.name) + '</div><div class="total">' + result.totalX +
    '</div><div class="hint">total vs 3 opponents, seeds ' + esc(result.baseSeed) + '…</div></div>' +
    '<div class="diff">Y − X<br>' + sign(result.totalDifference) + '</div>' +
    '<div class="card"><div class="hint">VERSION Y · ' + esc(versionY.name) + '</div><div class="total">' + result.totalY +
    '</div><div class="hint">' + (result.totalDifference > 0 ? 'Y is ahead on identical tasks' :
      result.totalDifference < 0 ? 'X is ahead on identical tasks' : 'dead level on identical tasks') + '</div></div></div>' +
    '<div class="why card"><strong>Verdict:</strong> ' + esc(result.verdict) + '</div>';
  $('compare-table').innerHTML =
    '<table><tr><th>Opponent</th><th>Seed</th><th>X score</th><th>Y score</th><th>Difference Y−X</th><th>Opp. vs X</th><th>Opp. vs Y</th><th>Changed orders</th></tr>' +
    result.perOpponent.map((r) => '<tr><td>' + esc(r.opponentName) + '</td><td>' + esc(r.seed) + '</td><td>' +
      r.scoreX + '</td><td><strong>' + r.scoreY + '</strong></td><td class="win">' + sign(r.difference) + '</td><td>' +
      r.opponentScoreVsX + '</td><td>' + r.opponentScoreVsY + '</td><td>' + r.changedOrders.length + '</td></tr>').join('') + '</table>';
  const changed = result.perOpponent.flatMap((r) =>
    r.changedOrders.map((c) => ({ opponent: r.opponentName, seed: r.seed, ...c })));
  $('compare-changed').innerHTML = changed.length
    ? '<table><tr><th>Vs opponent (seed)</th><th>Playing · order</th><th>Size</th><th>Ceiling</th><th>X bid</th><th>Y bid</th><th>X result</th><th>Y result</th></tr>' +
      changed.slice(0, 5).map((c) => '<tr><td>' + esc(c.opponent) + ' (' + esc(c.seed) + ')</td><td>P' + c.playing +
        ' · #' + c.number + '</td><td>' + c.size + '</td><td>' + c.ceiling + '</td><td>' + (c.bidX ?? 'pass') +
        '</td><td>' + (c.bidY ?? 'pass') + '</td><td>' + esc(c.before) + '</td><td class="win">' + esc(c.after) +
        '</td></tr>').join('') + '</table>' +
      (changed.length > 5 ? '<p class="hint">…and ' + (changed.length - 5) + ' more changed orders.</p>' : '')
    : '<p class="hint">No order changed outcome between X and Y on these seeds.</p>';
}
$('compare-run').addEventListener('click', compareRender);

// ---------- 5 · Developer ----------
$('dev-interface').textContent = BOT_INTERFACE_SOURCE +
  '\n\n// Built-in reference bots (all deterministic):\n' + describeBuiltinBotStrategies();
$('custom-margin').addEventListener('input', (e) => {
  $('custom-margin-label').textContent = e.target.value + '%';
});
$('custom-add').addEventListener('click', () => {
  const bot = makeCustomBotFromParameters(
    $('custom-name').value, Number($('custom-margin').value) / 100, Number($('custom-min').value));
  const existing = bots.findIndex((b) => b.id === bot.id);
  if (existing >= 0) bots[existing] = bot; else bots.push(bot);
  refreshAllSelects();
  $('arena-bot-b').value = bot.id;
  arenaNewDuel(0);
  $('custom-note').textContent = bot.name + ' added (' + bot.tagline + ') and seated as Bot B in the Arena. ' +
    'It is a plain decideBid(state) function, exactly like the built-ins.';
});
$('dev-export').addEventListener('click', () => {
  $('dev-json').value = exportDuelLogAsJson(arena.log);
  $('dev-io-note').textContent = 'Exported duel seed ' + arena.log.seed + ', hash ' + arena.log.hash +
    ' (' + $('dev-json').value.length + ' bytes).';
});
$('dev-download').addEventListener('click', () => downloadDuelLogJson(arena.log));
$('dev-import').addEventListener('click', () => {
  const result = importDuelLogFromJson($('dev-json').value);
  if (!result.ok) { $('dev-io-note').textContent = 'Import refused: ' + result.error; return; }
  replay.log = result.log;
  replay.step = 60;
  if (bots.some((b) => b.id === result.log.botOneId)) $('replay-bot-a').value = result.log.botOneId;
  if (bots.some((b) => b.id === result.log.botTwoId)) $('replay-bot-b').value = result.log.botTwoId;
  $('replay-seed').value = result.log.seed;
  replayRender();
  showScreen('replay');
});

// ---------- init ----------
function refreshAllSelects() {
  fillBotSelect($('arena-bot-a'), $('arena-bot-a').value || 'taktik-v1');
  fillBotSelect($('arena-bot-b'), $('arena-bot-b').value || 'sprint');
  fillBotSelect($('replay-bot-a'), $('replay-bot-a').value || 'taktik-v1');
  fillBotSelect($('replay-bot-b'), $('replay-bot-b').value || 'sprint');
  fillBotSelect($('compare-x'), $('compare-x').value || 'taktik-v1');
  fillBotSelect($('compare-y'), $('compare-y').value || 'taktik-v2');
}
refreshAllSelects();
const params = new URLSearchParams(location.search);
const startStep = Number(params.get('step') || 0);
if (params.get('seed')) { $('arena-seed').value = params.get('seed'); $('replay-seed').value = params.get('seed'); }
arenaNewDuel(params.get('screen') === 'arena' || !params.get('screen') ? startStep : 37);
replayLoad(params.get('screen') === 'replay' ? startStep : 42);
leagueRender();
compareRender();
if (params.get('screen')) showScreen(params.get('screen'));
