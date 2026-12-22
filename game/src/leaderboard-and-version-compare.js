// Leaderboard round-robin and version comparison, both driven by runDuel
// from the real engine — no hard-coded results anywhere.
import { runDuel, flattenDuelRounds } from './sealed-bid-duel-engine.js';

// Round-robin: every pair meets in both seat orders (one duel with X in
// Seat A first, one with Y in Seat A first, neighbouring seeds so the two
// meetings are distinct). 3 points per duel win, 1 per draw, 0 per loss.
export function runRoundRobinLeaderboard(bots, baseSeed) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0,
  }]));
  const matches = [];
  let meeting = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        const seed = String(Number(baseSeed) + meeting * 101);
        meeting++;
        const log = runDuel(first, second, seed);
        const scoreFirst = log.totals[first.id];
        const scoreSecond = log.totals[second.id];
        matches.push({
          seed, hash: log.hash,
          firstId: first.id, secondId: second.id,
          firstName: first.name, secondName: second.name,
          scoreFirst, scoreSecond,
          winnerId: log.winnerBotId,
        });
        const rowF = table.get(first.id);
        const rowS = table.get(second.id);
        rowF.played++; rowS.played++;
        rowF.scoreSum += scoreFirst; rowS.scoreSum += scoreSecond;
        if (log.winnerBotId === first.id) { rowF.wins++; rowS.losses++; rowF.points += 3; }
        else if (log.winnerBotId === second.id) { rowS.wins++; rowF.losses++; rowS.points += 3; }
        else { rowF.draws++; rowS.draws++; rowF.points += 1; rowS.points += 1; }
      }
    }
  }
  const rows = [...table.values()]
    .map((r) => ({ ...r, averageScore: r.played ? r.scoreSum / r.played : 0 }))
    .sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || a.name.localeCompare(b.name));
  // One-line verdict for the screen: who leads, by how much, and whether
  // the lead is points or only the average-score tiebreak.
  const [champion, runnerUp] = rows;
  const verdict = !runnerUp
    ? champion.name + ' leads the league.'
    : champion.points > runnerUp.points
      ? champion.name + ' leads by ' + (champion.points - runnerUp.points) +
        ' league point' + (champion.points - runnerUp.points === 1 ? '' : 's') +
        ' over ' + runnerUp.name + ' (' + champion.points + ' vs ' + runnerUp.points + ').'
      : champion.name + ' and ' + runnerUp.name + ' are level on ' + champion.points +
        ' points; ' + champion.name + ' leads on average score (' +
        champion.averageScore.toFixed(1) + ' vs ' + runnerUp.averageScore.toFixed(1) + ').';
  return { baseSeed: String(baseSeed), rows, matches, verdict };
}

// Orders where the version bot's outcome changed between its X-duel and its
// Y-duel against the same opponent on the same seed: winner or profit moved.
export function findChangedOrders(logX, logY, versionXId, versionYId, opponentId) {
  const roundsX = flattenDuelRounds(logX);
  const roundsY = flattenDuelRounds(logY);
  const changed = [];
  for (let k = 0; k < roundsX.length; k++) {
    const rx = roundsX[k];
    const ry = roundsY[k];
    const outcome = (r, versionId) =>
      r.winnerBotId === versionId ? 'won +' + r.profit : r.winnerBotId === opponentId ? 'lost' : 'nobody';
    const before = outcome(rx, versionXId);
    const after = outcome(ry, versionYId);
    if (before !== after) {
      changed.push({
        playing: rx.playing, number: rx.number, size: rx.size, ceiling: rx.ceiling,
        bidX: rx.seatABotId === versionXId ? rx.bidA : rx.bidB,
        bidY: ry.seatABotId === versionYId ? ry.bidA : ry.bidB,
        before, after,
      });
    }
  }
  return changed;
}

// Version comparison: X and Y each face the same three opponents on the same
// seeds. Shows per-opponent totals, the score difference, and changed orders.
export function compareBotVersions(versionX, versionY, opponents, baseSeed) {
  const perOpponent = opponents.map((opponent, idx) => {
    const seed = String(Number(baseSeed) + idx * 1009);
    const logX = runDuel(versionX, opponent, seed);
    const logY = runDuel(versionY, opponent, seed);
    return {
      opponentId: opponent.id,
      opponentName: opponent.name,
      seed,
      hashX: logX.hash,
      hashY: logY.hash,
      scoreX: logX.totals[versionX.id],
      scoreY: logY.totals[versionY.id],
      opponentScoreVsX: logX.totals[opponent.id],
      opponentScoreVsY: logY.totals[opponent.id],
      difference: logY.totals[versionY.id] - logX.totals[versionX.id],
      changedOrders: findChangedOrders(logX, logY, versionX.id, versionY.id, opponent.id),
    };
  });
  const totalX = perOpponent.reduce((s, r) => s + r.scoreX, 0);
  const totalY = perOpponent.reduce((s, r) => s + r.scoreY, 0);
  const totalDifference = totalY - totalX;
  const changedOrderCount = perOpponent.reduce((s, r) => s + r.changedOrders.length, 0);
  const opponentsImproved = perOpponent.filter((r) => r.difference > 0).length;
  const opponentsWorse = perOpponent.filter((r) => r.difference < 0).length;
  // Plain verdict: is Y actually better, against how many of the three
  // opponents, and how many individual orders flipped to get there?
  const verdict = totalDifference === 0
    ? versionY.name + ' scores exactly what ' + versionX.name + ' scores (' + totalY +
      ') on identical tasks; ' + changedOrderCount + ' orders changed outcome but cancelled out.'
    : (totalDifference > 0 ? versionY.name : versionX.name) + ' is ahead by ' +
      Math.abs(totalDifference) + ' on identical tasks — ' + versionY.name + ' improved against ' +
      opponentsImproved + ' of ' + perOpponent.length + ' opponents' +
      (opponentsWorse ? ', went backwards against ' + opponentsWorse : '') +
      ', with ' + changedOrderCount + ' orders changing outcome.';
  return {
    versionX, versionY, baseSeed: String(baseSeed), perOpponent,
    totalX, totalY, totalDifference, changedOrderCount, verdict,
  };
}
