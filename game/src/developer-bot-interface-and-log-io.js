// Developer page support: the bot interface contract, JSON export/import of
// a full duel log (with hash verification on import), and a parameter-built
// custom bot so a developer can try a strategy without editing source.
import { shortHashOfDuelLog } from './sealed-bid-duel-engine.js';

// The bot interface, shown verbatim on the Developer page:
//   function decideBid(state) -> integer bid | null (pass)
// state = { botId, seat, playing, orderNumber, ordersLeft, orderSize,
//           ceiling, cost, capacityLeft, scoreSoFar, random }
// A bid is valid only if integer, > cost (3 x size), <= ceiling, and the
// bot still holds at least orderSize capacity. Lowest valid bid wins the
// order; equal bids go to Seat A. Winner earns bid - cost.
export const BOT_INTERFACE_SOURCE = [
  '// A BotArena bot: one function, visible state in, bid or pass out.',
  'export const myBot = {',
  "  id: 'my-bot', name: 'MyBot',",
  '  decideBid(state) {',
  '    // state: { seat, playing, orderNumber, ordersLeft, orderSize,',
  '    //          ceiling, cost, capacityLeft, scoreSoFar, random }',
  '    if (state.capacityLeft < state.orderSize) return null; // pass',
  '    const headroom = state.ceiling - state.cost; // cost = 3 x size',
  '    if (headroom < 2) return null;               // too thin',
  '    return state.cost + Math.ceil(headroom * 0.4); // integer bid',
  '  },',
  '};',
].join('\n');

// Export: the full duel log as pretty JSON (seed, orders, all 60 rounds,
// totals, winner, hash) — enough to replay the duel anywhere.
export function exportDuelLogAsJson(log) {
  return JSON.stringify(log, null, 2);
}

export function downloadDuelLogJson(log) {
  const blob = new Blob([exportDuelLogAsJson(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'botarena-duel-seed-' + log.seed + '-' + log.hash + '.json';
  link.click();
  URL.revokeObjectURL(url);
}

// Import: parse a duel log and verify its hash before trusting it, so a
// tampered or truncated log is rejected instead of replayed as fact.
export function importDuelLogFromJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Not valid JSON.' };
  }
  if (!log || log.app !== 'BotArena' || !Array.isArray(log.playings) || log.playings.length !== 2)
    return { ok: false, error: 'Not a BotArena duel log (needs app, seed and two playings).' };
  // Shape checks before the hash check, so a truncated or hand-edited log
  // fails with the exact piece that is missing instead of a bare hash
  // mismatch: a real duel is 30 orders played twice (60 rounds), seats
  // swapped in playing 2, with totals for both bots.
  if (log.seed === undefined || !log.botOneId || !log.botTwoId)
    return { ok: false, error: 'Duel log is missing its seed or bot ids.' };
  if (!Array.isArray(log.orders) || log.orders.length !== 30)
    return { ok: false, error: 'Duel log must carry exactly 30 orders (found ' +
      (Array.isArray(log.orders) ? log.orders.length : 'none') + ').' };
  for (const playing of log.playings)
    if (!Array.isArray(playing.rounds) || playing.rounds.length !== 30)
      return { ok: false, error: 'Each playing must carry exactly 30 rounds (60 in all).' };
  if (log.playings[1].seatABotId !== log.botTwoId || log.playings[1].seatBBotId !== log.botOneId)
    return { ok: false, error: 'Playing 2 must swap the seats of playing 1.' };
  if (!log.totals || typeof log.totals[log.botOneId] !== 'number' ||
      typeof log.totals[log.botTwoId] !== 'number')
    return { ok: false, error: 'Duel log is missing numeric totals for both bots.' };
  const { hash, ...withoutHash } = log;
  const recomputed = shortHashOfDuelLog(withoutHash);
  if (recomputed !== hash)
    return { ok: false, error: 'Hash mismatch: log says ' + hash + ', contents hash to ' + recomputed + '. Refusing to replay a tampered log.' };
  return { ok: true, log };
}

// A custom bot built from Developer-page sliders: ask marginShare of the
// headroom, pass when headroom is under minHeadroom. Same decideBid shape
// as every built-in bot, so it can enter the Arena immediately.
export function makeCustomBotFromParameters(name, marginShare, minHeadroom) {
  const cleanName = (name || 'MyBot').trim() || 'MyBot';
  return {
    id: 'custom-' + cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: cleanName,
    tagline: 'custom — ' + Math.round(marginShare * 100) + '% of headroom',
    colour: '#7ee08a',
    decideBid(state) {
      const headroom = state.ceiling - state.cost;
      if (headroom < Math.max(1, minHeadroom) || state.capacityLeft < state.orderSize) return null;
      return state.cost + Math.max(1, Math.min(headroom, Math.ceil(headroom * marginShare)));
    },
  };
}
