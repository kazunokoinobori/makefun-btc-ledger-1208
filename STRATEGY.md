# STRATEGY.md — BTC Ledger bot

## The market as the rules define it

The bot trades ETH, SOL and RAY against BTC on 15-minute candles quoted in
BTC (pBTC per whole unit). It starts with 1 BTC of paper money, pays a 0.3%
fee on every trade, and every trade must be at least 20% of total holdings.
Orders fill at the open of the asset's next candle. The score is the final
BTC times one minus the worst drawdown, so a gain bought with a deep
drawdown scores worse than the same gain held shallow.

## The one idea

**Buy only a sustained uptrend, sell when it breaks, sit in BTC the rest of
the time.** One logic, applied identically to all three assets:

- **Entry.** When an asset's return over the last 8 candles (2 hours) is at
  least **+1.00%** and the current candle closed up (close > open), buy
  **40%** of total holdings.
- **Exit (whole position, sell 100%).** When any of these trips:
  - the 2-hour return falls to **−3.00%** or below (the trend broke);
  - the close is **3.00%** below the fill price (stop-loss);
  - the close is **4.00%** below the highest close since entry (trailing stop).
- **Otherwise hold.** No mean reversion, no pyramiding, no per-asset rules.

## Why this shape

On the dev window (2026-12-01–04) all three assets rise against BTC
(buy-and-hold: ETH +9.5%, SOL +7.1%, RAY +9.9%), yet the kit's 1-candle
momentum baseline finishes at 0.788 BTC with a 21.2% drawdown: single-candle
signals whipsaw and the 0.3% fee eats every round trip. A 2-hour filter
trades only 4 times in 288 steps and lets the uptrend do the work, while the
stop-loss and trailing stop cap the downside the score punishes. A
mean-reversion variant was tested and scored below hold (0.998), so it was
dropped; pyramiding was tested and raised the drawdown faster than the
final BTC, so it was dropped too.

## Parameters (chosen on the dev window; neighbours score 1.02–1.04, so the
family is a plateau, not a single sharp peak)

| Parameter | Value |
| --- | --- |
| Momentum lookback | 8 candles (2 hours) |
| Buy threshold | +100 bps, confirmed by an up candle |
| Momentum exit | −300 bps |
| Stop-loss | −300 bps from the fill |
| Trailing stop | −400 bps from the peak since entry |
| Buy size | 40% of total holdings |
| Sell size | 100% (whole position) |

## Bookkeeping (exact, no drift from the replay)

The bot tracks its BTC balance and each position's quantity with the same
integer arithmetic as the rules: a buy spends floor(E × 40 / 100) of total
holdings E and is only sent when it fits the BTC balance less the buys still
waiting to fill; a sell of 100% sells the whole position, so it can never be
rejected for no position. A pending order is settled at the next line for
that asset only when that line closes exactly 15 minutes after the order's
line — otherwise the order was rejected (no candle) and nothing changed.
All prices, quantities and balances are BigInt; momentum is integer basis
points. No randomness, no clock, no environment, no network: two runs on the
same candles give the same decision on every line.

## Dev-window result (kit dataset, harness's own ledger)

- **Score 1.0491 BTC — final 1.0689 BTC, worst drawdown 1.85%, 4 filled
  trades, 0 rejected orders** (SOL 1 buy held to the end, RAY 2 buys / 1
  sell, ETH no trade).
- Baselines on the same window: hold 1.0000 BTC; 1-candle momentum
  0.6209 BTC (final 0.7880, drawdown 21.2%).

## Risks

- The parameters were tuned on one 3-day dev window; the final window
  (2026-12-11–14) is a different 3 days. The rules are deliberately
  conservative — few trades, a stop-loss, and sitting in BTC when no trend
  qualifies — so a flat or falling final window should cost little: with no
  qualifying uptrend the bot stays in BTC near 1.0000.
- If an asset gaps and never prints a next-step candle, the pending order is
  rejected and the bot simply waits for the asset's next line.
