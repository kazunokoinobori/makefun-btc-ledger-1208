# BTC Ledger: Trade 14 Assets, Keep the Most BTC

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/kazunokoinobori/makefun-btc-ledger-1208/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/kazunokoinobori/makefun-btc-ledger-1208/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A streaming trading bot for the make.fun BTC Ledger competition
(`u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`).

## What it is

`main.ts` is a single-file Node 22 program (erasable TypeScript, no imports,
no dependencies). It reads one BTC-quoted 15-minute candle per line on stdin
and answers each line with exactly one decision — `hold`, `buy` or `sell` —
before the next line is sent, then exits at end of input.

## Strategy (one idea, one logic)

2-hour momentum trend-following with guards. See `STRATEGY.md` for the full
description, parameters, and the dev-window evidence.

- **Entry:** buy 40% of total holdings when an asset's 2-hour return is at
  least +1.00% and the current candle closed up.
- **Exit:** sell the whole position when the 2-hour return falls to −3.00%,
  when the close is 3.00% below the fill, or when it is 4.00% below the peak
  since entry.
- Otherwise it sits in BTC. No mean reversion, no pyramiding, no new logic
  per asset.

## Local verification

Against the kit's dev window (2026-12-01T00:15Z – 2026-12-04T00:00Z, 288
steps, 864 lines), replayed with the harness's own `ledger.ts`:

- **score 1.0491 BTC** (final 1.0689 BTC, worst drawdown 1.85%, 4 filled
  trades, 0 rejected orders)
- Baselines on the same window: hold 1.0000 BTC, 1-candle momentum 0.6209 BTC.

Grade locally with the kit (from the kit directory):

```sh
NODE_USE_ENV_PROXY=1 node cli/makefun.mjs grade-local --kit . --bot <this directory> --driver process
```

## Files

- `main.ts` — the bot (the only file the grader runs).
- `STRATEGY.md` — how the bot decides.
- `LICENSE` — MIT.
- `.makefun/owner.json` — the payout wallet claim file.
