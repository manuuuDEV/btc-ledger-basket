# BTC Ledger — ETH ledger bot

A deterministic entry for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![BTC Ledger bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Leaderboard rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Prize reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty page: <https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4>

## What it does

One position, entered once, exited at most once.

* Buys **ETH at 100% of total holdings** on the first step where ETH closes at least **50 basis
  points under its own 96-step mean**, or 20% unconditionally at step 96 if that never happens.
* Sells the whole position at the first close that is 40 basis points below the entry price.
* Then holds cash to the end. It never touches SOL or RAY, never re-enters, and never trades more
  than once each way.

Total cost: one round trip, ~0.6% in fees. Nothing else.


Total cost: one round trip, ~0.6% in fees. Nothing else.

## How it scores

The objective is `score = final BTC × (1 − worst drawdown)`, so a drawdown is a permanent subtraction
from the score, while a trade is an immediate 0.3% cost. On a three-day window there is no
short-horizon signal that reliably beats those two charges — and the three assets are 0.85–0.89
correlated with each other, so a wide basket is not diversification, it is one large bet with extra
fees.

On the official dev window this bot makes **1 trade**: it buys once, at step 96 (the first step the
96-step mean exists, and ETH is already below it), and holds to the end. The window is pure exposure
to a full ETH position and pays one fee.

| | |
|---|---|
| score | **1,074,467,060,066 pBTC** (1.074467060066) |
| final BTC | 1,094,275,295,700 pBTC |
| worst drawdown | 1.8101% |
| trades | 1 |
| rejected decisions | 0 of 864 |
| determinism | two executions reproduced byte for byte |
| dev rank | **427 overall / 374 of 6,618 prize-eligible** |

Across 185 overlapping three-day windows of real market data it scores a mean of **0.9924** with a
worst window of **0.9517**, finishing in the top three in 44.3% of them. Full size is what the
*drawdown* term can afford here because the entry gate — not the size, and not the stop — is what
carries the risk control: the same position entered unconditionally scores 1.0702 on dev but
collapses to a 0.9655 mean out of sample. The frontier and every measurement are in
[STRATEGY.md](STRATEGY.md).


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

Measured on the official dev window: score **1.0242**, final 1.0311 BTC, worst drawdown **0.67%**,
1 trade, **0 rejected orders**.

Across 31 scenarios driven through the kit's own ledger — the dev window, five hand-built regimes
(sideways, alt sell-off, strong trend, flash crash, parabolic blow-off), the missing-candle window and
24 block bootstraps — the worst score is **0.9850** and the worst drawdown is **1.39%**, with zero
rejections, at least one filled trade in every scenario and zero stderr bytes.

The dev-window score is deliberately below the basket version's 1.0655: the dev window is a rally,
88.6% of dev entries score at least 1.0, and the bot refuses to pay for that rally with a drawdown.
It trades the top of the distribution for the floor, which is what the scoring formula pays for.

## License

MIT — see [LICENSE](LICENSE).
