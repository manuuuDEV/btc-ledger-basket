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
* Sells the whole position at the first close that is 40 basis points below the entry price, or — once
  it is 200 bps in profit — at the first close 220 bps below its own high, whichever comes first.
* Then holds cash to the end. It never touches SOL or RAY, never re-enters, and never trades more
  than once each way.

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

Across 185 overlapping three-day windows of real market data it scores a mean of **0.9939** with a
worst window of **0.9652** and a worst drawdown of **2.53%**, ahead of the best-asset buy-and-hold in
1.1% of windows. Full size is what the
*drawdown* term can afford here because the entry gate — not the size, and not the stop — is what
carries the risk control: the same single-asset shape entered unconditionally at step 2 scores 0.9747
on dev and clears only 15.1% of windows out of sample, and a momentum entry with no dip gate lifts
that hit rate to 27.6% while lowering the mean. The frontier and every measurement are in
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

Measured on the official dev window (working tree, `--worktree`): score **1,074,467,060,066 pBTC**,
final BTC **1,094,275,295,700**, worst drawdown **1.8101%**, 1 trade, **0 of 864** decisions rejected,
and `L1 regrade reproduced byte for byte` across the grader's two executions.

The trailing exit would not exist if it could only be reasoned about, so it is also driven directly:
a synthetic 300-step series that rises 30% then slides 22% produces exactly one `buy` (pct 20) and
one `sell` (pct 100), 900 of 900 lines answered, 0 illegal decisions.

Its cost on the practice window is zero by construction: the graded score, final BTC, drawdown and
trade count are identical with and without it, because ETH's pullbacks on that window never exceed
the 220 bps trail. Its value is on other windows, where it is the only exit that can act on a
position that is working.

## License

MIT — see [LICENSE](LICENSE).
