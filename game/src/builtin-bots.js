// Built-in deterministic bots. A bot is a plain object whose decideBid(state)
// receives the visible state (order size, ceiling, cost, own capacity left,
// own score, orders left, seat, and a seeded random stream) and returns one
// integer bid, or null to pass. No bot sees the opponent's bid or capacity.

function clampBid(state, wantedProfit) {
  const maxProfit = state.ceiling - state.cost;
  if (maxProfit < 1 || state.capacityLeft < state.orderSize) return null;
  const profit = Math.max(1, Math.min(maxProfit, Math.round(wantedProfit)));
  return state.cost + profit;
}

// Sprint: bids near the floor (cost + 2) to win volume early.
export const sprintVolumeBot = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'volume — always cost + 2',
  strategy: 'Bids cost + 2 to win volume; skips bulky thin orders early so ' +
    'capacity survives to the endgame. Fast, but leaves margin on the table.',
  colour: '#ffb454',
  decideBid(state) {
    // Volume, but not blind: skip bulky thin orders that burn the fleet.
    if (state.orderSize >= 4 && state.ceiling - state.cost < 8 && state.ordersLeft > 8) return null;
    return clampBid(state, 2);
  },
};

// Marge: bids for margin, asking most of the headroom, passes on thin orders.
export const margeMarginBot = {
  id: 'marge',
  name: 'Marge',
  tagline: 'margin — ~55% of headroom',
  strategy: 'Asks about 55% of the headroom (ceiling - cost) and passes ' +
    'when headroom is under 4, keeping capacity for richer orders.',
  colour: '#4dd0c4',
  decideBid(state) {
    const headroom = state.ceiling - state.cost;
    if (headroom < 4) return null; // thin order: keep capacity for richer ones
    return clampBid(state, Math.ceil(headroom * 0.55));
  },
};

// Taktik: adapts the margin it asks to capacity vs orders left. Plenty of
// capacity late -> bid low and spend it; scarce capacity -> ask more, and
// skip bulky low-ceiling orders that would strand the rest of the fleet.
export function makeTaktikBot(id, name, tagline, tuning) {
  return {
    id,
    name,
    tagline,
    strategy: tuning.strategy,
    colour: '#8ab6ff',
    decideBid(state) {
      const headroom = state.ceiling - state.cost;
      if (headroom < 1 || state.capacityLeft < state.orderSize) return null;
      const capacityPerOrderLeft = state.capacityLeft / state.ordersLeft;
      let share = tuning.baseShare;
      if (capacityPerOrderLeft < 0.7) share += tuning.scarceBonus; // capacity scarce: charge more
      if (capacityPerOrderLeft > 1.6) share -= tuning.plentyDiscount; // capacity plentiful: win more
      if (state.ordersLeft <= 6 && state.capacityLeft >= state.orderSize * 2) share = tuning.endgameShare;
      if (state.orderSize >= 4 && headroom < tuning.bulkyMinHeadroom && state.ordersLeft > 8) return null;
      return clampBid(state, Math.max(1, Math.ceil(headroom * share)));
    },
  };
}

export const taktikAdaptiveBotV1 = makeTaktikBot('taktik-v1', 'Taktik v1', 'adaptive — capacity-aware', {
  baseShare: 0.4, scarceBonus: 0.15, plentyDiscount: 0.15, endgameShare: 0.15, bulkyMinHeadroom: 5,
  strategy: 'Asks 40% of headroom, more when capacity per remaining order ' +
    'is scarce, less when it is plentiful; discounts hard in the endgame ' +
    'so no capacity is stranded.',
});

// Taktik v2: the tuned successor used on the version-comparison screen.
// Capacity is the scarce resource (24 units vs ~90 demanded), so v2 asks a
// larger share of the headroom and guards bulky orders harder than v1.
export const taktikAdaptiveBotV2 = makeTaktikBot('taktik-v2', 'Taktik v2', 'adaptive — tuned endgame', {
  baseShare: 0.55, scarceBonus: 0.15, plentyDiscount: 0.05, endgameShare: 0.1, bulkyMinHeadroom: 6,
  strategy: 'Taktik tuned up: asks 55% of headroom, guards bulky orders ' +
    'harder, and still spends down in the endgame. The version-compare ' +
    'screen measures exactly this change against v1.',
});

// Zufall-fix: seeded pseudo-random profit, sometimes passes. The random
// stream comes from the duel seed, so its duels replay bit for bit.
export const zufallFixSeededRandomBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'seeded random — fixed by seed',
  strategy: 'Seeded pseudo-random profit (passes about 15% of orders). ' +
    'The stream derives from the duel seed, so the same seed replays ' +
    'the identical duel — randomness without losing determinism.',
  colour: '#e58ad9',
  decideBid(state) {
    const headroom = state.ceiling - state.cost;
    if (headroom < 1 || state.capacityLeft < state.orderSize) return null;
    if (state.random() < 0.15) return null;
    return clampBid(state, 1 + Math.floor(state.random() * headroom * 0.85));
  },
};

// The four reference bots that play the leaderboard round-robin.
export const leaderboardBots = [sprintVolumeBot, margeMarginBot, taktikAdaptiveBotV1, zufallFixSeededRandomBot];

// Every bot the Arena selectors offer (leaderboard four + Taktik v2).
export const allBuiltinBots = [...leaderboardBots, taktikAdaptiveBotV2];

export function findBotById(bots, id) {
  return bots.find((b) => b.id === id) || bots[0];
}

// One readable line per built-in bot for the Developer page: what the
// strategy is, in the same words the bot cards summarise as a tagline.
export function describeBuiltinBotStrategies() {
  return allBuiltinBots
    .map((bot) => '// ' + bot.name + ' (' + bot.tagline + '): ' + bot.strategy)
    .join('\n');
}
