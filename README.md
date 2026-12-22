# botarena-dec22

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/alpha-hit/botarena-dec22/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/alpha-hit/botarena-dec22/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Bot strategies
compete in sealed-bid delivery-order duels; developers watch a duel live,
replay a loss order by order, run a round-robin leaderboard, and compare two
versions of their bot on identical tasks.

![Arena: live duel in progress](screenshots/1-arena.png)
![Replay: stepped to one order, with why it was won](screenshots/2-replay.png)
![Leaderboard: round-robin, both seat orders](screenshots/3-leaderboard.png)
![Version comparison: X vs Y on identical tasks](screenshots/4-compare.png)

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units**
  and pays at most a **ceiling of 8–28 points**.
- Each bot starts each playing with **24 capacity units**. Cost is
  **3 points per capacity unit**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, then submit one hidden integer bid, or pass.
- A bid is valid only if it is **above cost**, **at or under the ceiling**,
  and the bot has enough capacity left. An order with no valid bid goes to
  nobody.
- The **lowest valid bid wins**; on equal bids **Seat A wins the tie** (fixed
  seat priority, shown in the UI).
- The winner spends the capacity and earns **bid − cost**.
- The same 30 orders are **played twice with the seats swapped**; the higher
  total wins the duel, equal totals are a draw.

Determinism: the same seed and the same two bots always produce exactly the
same duel log. The seed and a short hash of the log are shown in large type
on the Arena and Replay screens.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with bids, winner, capacity left
   and running score visible. Each order card carries a **bid ladder**: one
   scale from cost (excluded) to ceiling, both sealed bids marked, the
   winner filled green — the leftmost valid marker always wins.
2. **Replay** — open any finished duel from its seed and step through every
   order, with a plain-language explanation of why each order was won or
   lost (margin, profit per capacity unit, capacity left, and the exact
   bid the loser needed to flip it — matching from Seat A, strictly under
   from Seat B), plus the seed and duel-log hash in large type.
3. **Leaderboard** — round-robin of the four built-in bots, each pair in
   both seat orders, with wins/draws/losses, league points (3/1/0),
   average score, and a one-line verdict on who leads and by how much.
4. **Version comparison** — bot version X and version Y (default Taktik v1
   vs v2) against the same three opponents on the same seeds, with the score
   difference, a plain verdict (ahead by how much, against how many
   opponents, how many orders flipped) and the list of changed orders.
5. **Developer** — the bot interface, a parameter-built custom bot that
   enters the Arena immediately, and JSON export/import of a full duel log
   (import re-hashes the log and refuses a tampered one).

Built-in deterministic bots: **Sprint** (volume, near-floor bids), **Marge**
(margin), **Taktik v1/v2** (adaptive to capacity and orders left) and
**Zufall-fix** (seeded pseudo-random).

## Open the app

Static files, no build step, no network requests. Serve `game/` with any
static HTTP server (ES modules do not load from `file://` in Chrome):

```sh
node serve.ts        # then open http://localhost:8080
```

## Bot interface

A bot is a JavaScript object whose `decideBid(state)` receives the visible
state and returns one integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot', name: 'MyBot',
  decideBid(state) {
    // state: { botId, seat, playing, orderNumber, ordersLeft, orderSize,
    //          ceiling, cost, capacityLeft, scoreSoFar, random }
    if (state.capacityLeft < state.orderSize) return null; // pass
    const headroom = state.ceiling - state.cost; // cost = 3 x size
    if (headroom < 2) return null;               // too thin
    return state.cost + Math.ceil(headroom * 0.4); // integer bid
  },
};
```

The opponent's bid and capacity stay hidden — that is the sealed bid.
`state.random()` is a seeded stream derived from the duel seed, so even a
random bot replays identically; never use `Math.random()` in a bot.

**Add a bot:** put an object like the above in `game/src/builtin-bots.js`
and add it to `allBuiltinBots` (and to `leaderboardBots` if it should play
the round-robin). Or use the Developer screen's parameter form to try a
strategy immediately without editing source.

## Duel log JSON

Export (Developer screen) carries the seed, all 30 orders, all 60 rounds
with bids/validity/winner/profit/capacity/score, both totals, the winner
and the log hash. Import verifies the hash before opening the log in
Replay, so a tampered or truncated log is refused instead of replayed.

## Layout

- `game/index.html` — the app shell (five screens)
- `game/src/sealed-bid-duel-engine.js` — exact rules, seeded orders, duel
  runner, round explanations, log hash
- `game/src/builtin-bots.js` — Sprint, Marge, Taktik v1/v2, Zufall-fix
- `game/src/leaderboard-and-version-compare.js` — round-robin and X-vs-Y
- `game/src/developer-bot-interface-and-log-io.js` — bot interface, JSON
  export/import with hash verification, custom-bot builder
- `game/src/arena-app.js`, `game/src/arena.css` — UI
- `main.ts` — Node 22 entry program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via the vendored make.fun library
  (`vendor/makefun-game.ts`, unchanged)

No third-party libraries. MIT licensed — see `LICENSE`.
