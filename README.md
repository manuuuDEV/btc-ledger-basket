# BTC Ledger — thin ETH bot

A deterministic entry for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![BTC Ledger bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Leaderboard rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Prize reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty page: <https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4>

## What it does

One small position, entered once, exited once.

* Buys **ETH at 20% of total holdings** — the smallest trade the rules allow — on the first step
  where ETH is above its own 96-step moving average, or unconditionally at step 120 if that never
  happens.
* Sells the whole position at the first close that is 100 basis points below the entry price, or
  below the lowest close of the previous 24 steps.
* Then holds cash to the end. It never touches SOL or RAY, never re-enters, and never trades more
  than once each way.

Total cost: one round trip, ~0.6% in fees. Nothing else.

## Why so little

The objective is `score = final BTC × (1 − worst drawdown)`, so a drawdown is a permanent subtraction
from the score, while a trade is an immediate 0.3% cost. On a three-day window there is no
short-horizon signal that reliably beats those two charges — and the three assets are 0.85–0.89
correlated with each other, so a wide basket is not diversification, it is one large bet with extra
fees.

Sizing every position down to the legal minimum shrinks the drawdown five-fold for 80% of the drift.
Across 185 overlapping three-day windows of real market data this bot scores between **0.9924 and
1.0062 in every single window**, and beats the previous 50/25/25 basket version in **154 of 185
(83.2%)** of them. The basket ranged from 0.9039 to 1.0743.

Full reasoning, the parameter justification, and every measurement are in [STRATEGY.md](STRATEGY.md).

## Protocol

`main.ts` speaks the kit's lockstep protocol on stdin/stdout: one JSON candle line in, exactly one
JSON decision line out, flushed per line.

```
{"asset":"ETH","t":1764548100000,"open":"31250000000","high":"...","low":"...","close":"...","volume":"0"}
{"action":"hold"}
```

* Line in, line out. Nothing is written after the last input line; EOF exits cleanly.
* Balances are exact `BigInt` pBTC (10⁻¹² BTC) and quantities exact `BigInt` of 10⁻¹² units. Every
  comparison is an integer product — no floating point anywhere in the accounting.
* No randomness, no clock reads, no environment lookups, no file or network I/O. Two runs of the same
  input produce byte-identical output (verified: 864/864 and 813/813 lines on the dev and gaps
  windows, 0 bytes on stderr).
* A line that is not the expected asset or not a plain integer price string is answered with `hold`.
  A missing candle is simply a step the bot does not see, which is safe: the rule depends on the
  bot's own close history, not on candlestick continuity.

## Run it

Node 22 or later (the harness runs the file with type stripping, so no build step is needed):

```sh
node main.ts < candles.ndjson
```

Local grading against the official dev window:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

Measured on the official dev window: score **0.9964**, final 0.9985 BTC, worst drawdown **0.20%**,
2 trades, **0 rejected orders**.

Across 31 scenarios driven through the kit's own ledger — the dev window, five hand-built regimes
(sideways, alt sell-off, strong trend, flash crash, parabolic blow-off), the missing-candle window and
24 block bootstraps — the worst score is **0.9915** and the worst drawdown is **2.01%**, with zero
rejections and zero stderr bytes.

The dev-window score is deliberately lower than the basket version's 1.0655: the dev window is a
rally, 88.6% of dev entries score at least 1.0, and a 20% position cannot compete inside a rally.
The bot trades that ceiling for a much shallower floor, which is what the scoring formula pays for.

## License

MIT — see [LICENSE](LICENSE).
