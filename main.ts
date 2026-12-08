// BTC Ledger bot: 2-hour momentum trend-following on ETH / SOL / RAY quoted in BTC.
//
// One idea, one logic: buy an asset only while its BTC-quoted price is in a
// sustained uptrend, sell it when the trend breaks or a guard trips, and
// otherwise sit in BTC. The dev window (2026-12-01..04) rises for all three
// assets against BTC (+7 to +10% buy-and-hold) yet the 1-candle momentum
// baseline loses 21% to whipsaw and fees, so this bot trades rarely: a
// 2-hour (8-candle) momentum filter, 40% of total holdings per entry, and
// exits on momentum reversal, a 3% stop-loss from the fill, or a 4% trailing
// stop from the peak since entry.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
//     One line per asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Anything else counts as a hold.
//   - Read lines until end of input, then exit.
//
// What it keeps of the rules, exactly, so its own view of what it holds can
// never drift from the replay's:
//   - An order decided on an asset's line fills at the open of that asset's
//     next candle, i.e. when the asset's next line closes at exactly
//     t + 15 minutes. When the next line is later (no candle at the next
//     step) the order was rejected and nothing changed.
//   - Total holdings E is the BTC balance plus every position at its latest
//     close, no fee. A buy of N spends floor(E x N / 100); it is only sent
//     when the spend fits the BTC balance less the buys still waiting to
//     fill, so it is never rejected for insufficient_btc. Its quantity is
//     floor(floor(spend x 9970 / 10000) x 10^12 / open) at the fill.
//   - A sell of 100% sells the whole position: the quantity is the position
//     itself, so it is never rejected for no_position or zero_qty while a
//     position is held. Proceeds are floor(value(qty, open) x 9970 / 10000).
//   - All amounts are BigInt; no float touches a price, a quantity or a
//     balance. Momentum is integer basis points: (now - old) x 10000 / old.
//   - No randomness, no time, no environment, no network: two runs on the
//     same candles give the same decision on every line.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts`
// with this directory mounted at /bot. One file, no import, erasable
// TypeScript (Node 22 runs it as it is). Lines are split on "\n" alone;
// every line read is answered, an empty one or one it cannot read with a hold.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;
const FEE_BPS = 30n;
const BPS = 10_000n;

// Strategy parameters (one logic; tuned on the kit's dev window, see STRATEGY.md).
const LOOKBACK = 8; // candles: 8 x 15 min = 2 hours of momentum
const BUY_BPS = 100; // buy when the 2-hour return is at least +1.00%
const SELL_BPS = -300; // sell when the 2-hour return falls to -3.00%
const STOP_LOSS_BPS = 300; // sell when the close is 3.00% below the fill
const TRAIL_BPS = 400; // sell when the close is 4.00% below the peak since entry
const BUY_PCT = 40; // each entry spends 40% of total holdings
const SELL_PCT = 100; // exits always close the whole position

const HOLD = { action: 'hold' } as const;

/** pBTC value of q (10^-12 units) at price p (pBTC per whole unit). */
const value = (q: bigint, p: bigint): bigint => (q * p) / PBTC;
/** An amount after the 0.3% fee. */
const afterFee = (x: bigint): bigint => (x * (BPS - FEE_BPS)) / BPS;
/** Integer basis points of now against old (truncates toward zero). */
const bpsOf = (now: bigint, old: bigint): number => Number(((now - old) * 10000n) / old);

/** One asset's view: price history, position, and the order waiting to fill. */
interface AssetView {
  closes: bigint[];
  latest: bigint;
  qty: bigint;
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
  entry: bigint;
  peak: bigint;
}

const views = new Map<string, AssetView>();
let btc = START_PBTC;

/** Total holdings E: the BTC balance plus every position at its latest close. */
function equity(): bigint {
  let e = btc;
  for (const v of views.values()) if (v.qty > 0n) e += value(v.qty, v.latest);
  return e;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and a
 * last line with no newline is yielded too. Each is answered before the next
 * is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the
 * replay: not JSON, a price that is not a U64 decimal of at most 20 digits)
 * is answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { closes: [], latest: 0n, qty: 0n, pending: null, entry: 0n, peak: 0n }));
  const o = BigInt(open);
  const k = BigInt(close);
  const now = t as number;

  // Settle the order decided on this asset's previous line: it filled at
  // this candle's open only when this is the very next step. Otherwise it
  // was rejected (no candle at the next step) and nothing changed.
  if (v.pending !== null) {
    if (now === v.pending.t + STEP_MS) {
      if (v.pending.side === 'buy') {
        const q = (afterFee(v.pending.amount) * PBTC) / o;
        if (q > 0n) {
          btc -= v.pending.amount;
          v.qty += q;
          v.entry = o;
          v.peak = o;
        }
      } else {
        const gross = value(v.pending.amount, o);
        btc += afterFee(gross);
        v.qty -= v.pending.amount;
      }
    }
    v.pending = null;
  }

  v.latest = k;
  v.closes.push(k);
  if (v.closes.length > LOOKBACK + 1) v.closes.shift();
  if (v.qty > 0n && k > v.peak) v.peak = k;

  const held = v.qty > 0n;
  const mom = v.closes.length > LOOKBACK ? bpsOf(k, v.closes[0]!) : 0;

  if (!held) {
    // Entry: a sustained uptrend (2-hour return >= +1%) confirmed by an up candle.
    if (v.closes.length > LOOKBACK && mom >= BUY_BPS && k > o) {
      const spend = (equity() * BigInt(BUY_PCT)) / 100n;
      let waitingBuys = 0n;
      for (const other of views.values()) if (other.pending !== null && other.pending.side === 'buy') waitingBuys += other.pending.amount;
      if (spend > 0n && spend <= btc - waitingBuys) {
        v.pending = { side: 'buy', amount: spend, t: now };
        return { action: 'buy', pct: BUY_PCT };
      }
    }
    return HOLD;
  }

  // Exit: the trend broke, or a guard tripped. A sell of 100% closes the
  // whole position, whatever it has shrunk to.
  const stopHit = bpsOf(k, v.entry) <= -STOP_LOSS_BPS;
  const trailHit = bpsOf(k, v.peak) <= -TRAIL_BPS;
  if (mom <= SELL_BPS || stopHit || trailHit) {
    v.pending = { side: 'sell', amount: v.qty, t: now };
    return { action: 'sell', pct: SELL_PCT };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
