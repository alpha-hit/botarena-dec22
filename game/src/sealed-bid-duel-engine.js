// BotArena sealed-bid duel engine — the exact rules, nothing else.
// 30 delivery orders (size 1-5, price ceiling 8-28). Each bot starts each
// playing with 24 capacity. Cost is 3 points per capacity unit. A bid is
// valid only as an integer above cost, at or under the ceiling, with enough
// capacity left. Lowest valid bid wins; equal bids go to Seat A (fixed seat
// priority, shown in the UI). The winner spends the capacity and earns
// bid - cost. The same 30 orders are played twice with the seats swapped;
// the higher total wins the duel, equal totals are a draw.
// Same seed + same two bots always produce the identical duel log.

export const DUEL_RULES = {
  ordersPerDuel: 30,
  minOrderSize: 1,
  maxOrderSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  startingCapacity: 24,
  costPerUnit: 3,
  seatPriority: 'Seat A wins ties',
};

// Deterministic 32-bit hash of any seed (number or string) -> uint32.
export function hashSeedToUint32(seed) {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32: small seeded PRNG, identical stream on every machine.
export function makeSeededRandom(seed) {
  let state = hashSeedToUint32(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders for a seed: size 1-5 units, ceiling 8-28 points. The
// ceiling tracks size (a per-unit market price of roughly 3.5-8.5 points,
// clamped into 8-28), so big orders usually pay more — while a low ceiling
// on a bulky order can still leave no bid above cost, as the brief notes.
export function generateOrdersFromSeed(seed) {
  const random = makeSeededRandom('orders:' + seed);
  const orders = [];
  for (let i = 0; i < DUEL_RULES.ordersPerDuel; i++) {
    const size = DUEL_RULES.minOrderSize + Math.floor(random() * 5);
    const perUnitCeiling = 3.5 + random() * 5;
    const ceiling = Math.max(DUEL_RULES.minCeiling,
      Math.min(DUEL_RULES.maxCeiling, Math.round(size * perUnitCeiling)));
    orders.push({ number: i + 1, size, ceiling });
  }
  return orders;
}

export function orderCost(order) {
  return DUEL_RULES.costPerUnit * order.size;
}

// Why a bid counts or not. Returns { valid, reason }.
export function validateBid(bid, order, capacityLeft) {
  const cost = orderCost(order);
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'bid ' + bid + ' is not an integer' };
  if (capacityLeft < order.size)
    return { valid: false, reason: 'only ' + capacityLeft + ' capacity left, order needs ' + order.size };
  if (bid <= cost) return { valid: false, reason: 'bid ' + bid + ' is not above cost ' + cost };
  if (bid > order.ceiling) return { valid: false, reason: 'bid ' + bid + ' is above ceiling ' + order.ceiling };
  return { valid: true, reason: 'valid bid' };
}

// The visible state handed to a bot: its own capacity and score, the order,
// and a seeded random stream (so even a random bot replays identically).
// The opponent's capacity and bid stay hidden — that is the sealed bid.
export function visibleStateForBot(bot, seat, playing, order, capacityLeft, scoreSoFar, seed) {
  return {
    botId: bot.id,
    seat, // 'A' or 'B'
    playing, // 1 or 2
    orderNumber: order.number,
    ordersLeft: DUEL_RULES.ordersPerDuel - order.number + 1, // including this order
    orderSize: order.size,
    ceiling: order.ceiling,
    cost: orderCost(order),
    capacityLeft,
    scoreSoFar,
    random: makeSeededRandom(seed + ':' + bot.id + ':playing' + playing + ':order' + order.number),
  };
}

// One playing of the 30 orders: botInSeatA vs botInSeatB, both start at 24.
export function runOnePlaying(orders, botInSeatA, botInSeatB, playing, seed) {
  let capacityA = DUEL_RULES.startingCapacity;
  let capacityB = DUEL_RULES.startingCapacity;
  let scoreA = 0;
  let scoreB = 0;
  const rounds = [];
  for (const order of orders) {
    const cost = orderCost(order);
    const bidA = botInSeatA.decideBid(visibleStateForBot(botInSeatA, 'A', playing, order, capacityA, scoreA, seed));
    const bidB = botInSeatB.decideBid(visibleStateForBot(botInSeatB, 'B', playing, order, capacityB, scoreB, seed));
    const checkA = validateBid(bidA, order, capacityA);
    const checkB = validateBid(bidB, order, capacityB);
    let winnerSeat = null;
    let profit = 0;
    if (checkA.valid && checkB.valid) winnerSeat = bidA <= bidB ? 'A' : 'B'; // tie -> Seat A priority
    else if (checkA.valid) winnerSeat = 'A';
    else if (checkB.valid) winnerSeat = 'B';
    if (winnerSeat === 'A') {
      profit = bidA - cost;
      capacityA -= order.size;
      scoreA += profit;
    } else if (winnerSeat === 'B') {
      profit = bidB - cost;
      capacityB -= order.size;
      scoreB += profit;
    }
    rounds.push({
      playing,
      number: order.number,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bidA: bidA ?? null,
      bidB: bidB ?? null,
      validA: checkA.valid,
      validB: checkB.valid,
      noteA: checkA.reason,
      noteB: checkB.reason,
      winnerSeat,
      winnerBotId: winnerSeat === 'A' ? botInSeatA.id : winnerSeat === 'B' ? botInSeatB.id : null,
      profit,
      capacityAfterA: capacityA,
      capacityAfterB: capacityB,
      scoreAfterA: scoreA,
      scoreAfterB: scoreB,
    });
  }
  return {
    playing,
    seatABotId: botInSeatA.id,
    seatBBotId: botInSeatB.id,
    rounds,
    scoreA,
    scoreB,
  };
}

// The inclusive integer window a valid bid had to land in on this order:
// above cost (3 x size) and at or under the ceiling. The window is empty
// when the ceiling does not clear cost, so no bid could ever be valid.
export function validBidWindow(round) {
  return { lowest: round.cost + 1, highest: round.ceiling, empty: round.ceiling <= round.cost };
}

// What the loser would have needed to bid to take this order instead.
// Seat priority is the subtle part: a Seat A loser only had to MATCH the
// winning bid (Seat A wins ties), while a Seat B loser had to bid strictly
// under it. Either way the bid still had to stay above cost, so when the
// winner already bid cost + 1 there was no winning reply at all.
export function bidLoserNeededToWin(round) {
  if (!round.winnerSeat) return null;
  const winBid = round.winnerSeat === 'A' ? round.bidA : round.bidB;
  const loserSeat = round.winnerSeat === 'A' ? 'B' : 'A';
  const needed = loserSeat === 'A' ? winBid : winBid - 1;
  // The loser spent nothing, so its capacity after the round is what it
  // held before it: under the order size, no bid could have been valid.
  const loserCapacity = loserSeat === 'A' ? round.capacityAfterA : round.capacityAfterB;
  const possible = needed > round.cost && needed <= round.ceiling && loserCapacity >= round.size;
  return { loserSeat, needed, possible, loserCapacity };
}

// Plain-language why for one round: won, lost, tie-break, or nobody —
// including the margin, the profit per capacity unit spent, the capacity
// the winner has left, and the exact bid the loser needed to flip it.
export function explainRoundOutcome(round, nameOfBot) {
  const a = nameOfBot(round.seatABotId ?? '') || 'Seat A';
  const b = nameOfBot(round.seatBBotId ?? '') || 'Seat B';
  const window = validBidWindow(round);
  if (!round.validA && !round.validB) {
    const windowText = window.empty
      ? 'the valid window was empty: ceiling ' + round.ceiling + ' does not clear cost ' + round.cost +
        ', so no bid above cost could fit under the ceiling'
      : 'a valid bid had to land in ' + window.lowest + '–' + window.highest +
        ' (above cost ' + round.cost + ', at or under ceiling ' + round.ceiling + ')';
    return 'Nobody wins order ' + round.number + ': no valid bid (' + a + ' ' + round.noteA + '; ' +
      b + ' ' + round.noteB + ') — ' + windowText + '. No capacity is spent.';
  }
  const winnerName = round.winnerSeat === 'A' ? a : b;
  const loserName = round.winnerSeat === 'A' ? b : a;
  const winBid = round.winnerSeat === 'A' ? round.bidA : round.bidB;
  const loseBid = round.winnerSeat === 'A' ? round.bidB : round.bidA;
  const loseValid = round.winnerSeat === 'A' ? round.validB : round.validA;
  const loseNote = round.winnerSeat === 'A' ? round.noteB : round.noteA;
  const capacityLeft = round.winnerSeat === 'A' ? round.capacityAfterA : round.capacityAfterB;
  const perUnit = (round.profit / round.size).toFixed(1);
  const earned = 'spends ' + round.size + ' capacity (' + capacityLeft + ' left), earns ' +
    winBid + ' - ' + round.cost + ' = +' + round.profit + ' (' + perUnit + ' per unit)';
  const flip = bidLoserNeededToWin(round);
  const flipText = flip.possible
    ? loserName + ' needed ' + flip.needed + (flip.loserSeat === 'A'
        ? ' or less to flip it (matching wins the tie from Seat A).'
        : ' or less to flip it (Seat B must bid strictly under).')
    : flip.loserCapacity < round.size
      ? loserName + ' had no winning reply: only ' + flip.loserCapacity +
        ' capacity left for a size-' + round.size + ' order.'
      : loserName + ' had no winning reply: ' + winBid + ' is already the lowest valid bid.';
  if (round.validA && round.validB && round.bidA === round.bidB)
    return 'Equal bids ' + round.bidA + ' = ' + round.bidB + ', so fixed seat priority decides: Seat A (' +
      a + ') wins the tie, ' + earned + '. ' + flipText;
  if (!loseValid)
    return winnerName + ' wins order ' + round.number + ' with the only valid bid ' + winBid + ' (' +
      loserName + ' ' + loseNote + '), ' + earned + '. ' + flipText;
  const margin = loseBid - winBid;
  return winnerName + ' wins order ' + round.number + ': lowest valid bid ' + winBid + ' undercuts ' +
    loserName + "'s " + loseBid + ' by ' + margin + '. ' + winnerName + ' ' + earned + '. ' + flipText;
}

// Short hash of the whole duel log (FNV-1a over its canonical JSON).
export function shortHashOfDuelLog(logWithoutHash) {
  const text = JSON.stringify(logWithoutHash);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// A full duel: the seed's 30 orders played twice, seats swapped, totals decide.
export function runDuel(botOne, botTwo, seed) {
  const orders = generateOrdersFromSeed(seed);
  const playing1 = runOnePlaying(orders, botOne, botTwo, 1, seed);
  const playing2 = runOnePlaying(orders, botTwo, botOne, 2, seed);
  for (const r of playing1.rounds) { r.seatABotId = playing1.seatABotId; r.seatBBotId = playing1.seatBBotId; }
  for (const r of playing2.rounds) { r.seatABotId = playing2.seatABotId; r.seatBBotId = playing2.seatBBotId; }
  const totalOne = playing1.scoreA + playing2.scoreB;
  const totalTwo = playing1.scoreB + playing2.scoreA;
  const log = {
    app: 'BotArena',
    logVersion: 1,
    seed: String(seed),
    seatPriority: DUEL_RULES.seatPriority,
    rules: { ...DUEL_RULES },
    botOneId: botOne.id,
    botTwoId: botTwo.id,
    orders,
    playings: [playing1, playing2],
    totals: { [botOne.id]: totalOne, [botTwo.id]: totalTwo },
    winnerBotId: totalOne > totalTwo ? botOne.id : totalTwo > totalOne ? botTwo.id : null,
  };
  log.hash = shortHashOfDuelLog(log);
  return log;
}

// All 60 rounds in play order (playing 1 orders 1-30, then playing 2).
export function flattenDuelRounds(log) {
  return [...log.playings[0].rounds, ...log.playings[1].rounds];
}
