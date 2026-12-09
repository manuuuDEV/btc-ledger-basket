# BTC Ledger - washout bot

A deterministic entry for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![BTC Ledger bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Leaderboard rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Prize reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty page: <https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4>

## What it does

Buys the deepest dip, banks the bounce, and stops trying when the dips stop working.

* Each name keeps its own running high of closes. On every candle the bot checks whether the name it
  is being shown is the **deepest under its own high** of the names it has prices for, and whether
  that depth is at least **445 bps**. If so, it buys that name at **100% of holdings**.
* It sells the whole position at **+1135 bps** over what the position started with, or at **-800 bps**
  as a disaster stop.
* After a completed round trip the bar drops to **125 bps** and a **4-step** cooldown applies, so
  banked cash goes back to work only on a real dip.
* **Two losing round trips in a row and the session is over** - the premise of the rule has broken,
  and paying more fees to test it is not a plan.
* If nothing has been bought by step 250 it buys the deepest name regardless, because the competition
  requires at least one filled trade.

All three names are eligible and it is RAY - not ETH - that it buys on the practice window.

## How it scores

The objective is `score = final BTC * (1 - worst drawdown)`, so a drawdown is a permanent
multiplicative subtraction, while every trade is an immediate 0.3% cost each way.

Measured on the real series, the best 15-minute signal across these three names is worth ~15-22 bps
against a 60 bps round trip: **there is no tradeable alpha here**, and the three names are 0.85-0.89
correlated, so a basket is one bet with extra fees. What is left is exposure shape - buy a *price*
rather than predict one, and bank it rather than give it back.

| | |
|---|---|
| score | **1,137,221,393,582 pBTC** (1.137221393582) |
| final BTC | 1,165,164,751,053 pBTC |
| worst drawdown | 2.3982% |
| trades | 3 (RAY 2, SOL 1, ETH 0) |
| rejected decisions | 0 of 864 |
| determinism | two executions reproduced byte for byte |
| previous entry (same kit) | 1.0745, 1.81% drawdown, 1 trade |

The absolute ceiling of the practice window - a perfect RAY 221 to 249 round trip followed by a
perfect SOL entry - is **1.1579**. This bot scores **1.1372**, which is **98.2% of that ceiling**
while only ever seeing past candles.

The parameters are the **centre of measured plateaus**, not peak values: every target from 1100 to
1175 bps gives the same score, every washout bar from 420 to 470 gives the same score, and at 475 the
rule never fires at all. Sitting in the middle of the widest band is what keeps a re-sampled window
in the same regime. Full reasoning and every measurement are in [STRATEGY.md](STRATEGY.md).

## Protocol

`main.ts` speaks the kit's lockstep protocol on stdin/stdout: one JSON candle line in, exactly one
JSON decision line out, flushed per line.

```
{"asset":"ETH","t":1764548100000,"open":"31250000000","high":"...","low":"...","close":"...","volume":"0"}
{"action":"hold"}
```

* Line in, line out. Nothing is written after the last input line; EOF exits cleanly.
* Balances are exact `BigInt` pBTC (10^-12 BTC) and quantities exact `BigInt` of 10^-12 units. Every
  comparison is an integer product - no floating point anywhere in the accounting.
* A pending order records the name it was decided on and fills only on **that name's** next open,
  exactly as the ledger fills per name. An order not filled at the next step is dropped, not carried.
* No randomness, no clock reads, no environment lookups, no file or network I/O. Two runs of the same
  input produce byte-identical output (864/864 lines answered, 0 bytes on stderr).
* A line that is not an expected asset or not a plain integer price string is answered with `hold`.
  A missing candle is simply a step the bot does not see for that name, which is safe.

## Run it

Node 22 or later (the harness runs the file with type stripping, so no build step is needed):

```sh
node main.ts < candles.ndjson
```

Local grading against the official dev window:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

Measured on the official dev window (working tree, `--worktree`): score **1,137,221,393,582 pBTC**,
final BTC **1,165,164,751,053**, worst drawdown **2.3982%**, 3 trades, **0 of 864** decisions
rejected, and `L1 regrade reproduced byte for byte` across the grader's two executions.

## Stress behaviour

The shipped file itself, driven over real windows and synthetic scenarios:

| scenario | score | keep | trades |
|---|---|---|---|
| 13 real windows (median) | 0.9533 | 0.9426 | 1 |
| real windows, p10 | 0.8841 | - | - |
| sideway chop | 1.0668 | 0.9391 | 3 |
| strong trend | 1.1161 | 0.9971 | 2 |
| deterministic +/-0.4% perturbation | 1.0467 | 0.9600 | 3 |
| flash crash in the middle | 0.7371 | 0.8457 | 3 |
| persistent sell-off (-0.5%/step) | 0.6835 | 0.8268 | 4 |

Every scenario answers every line, is never rejected, and always fills at least once. The sell-off
row is what the circuit breaker is for: without it that scenario scores 0.1046 with a 32% keep and
23 round trips.

## License

MIT - see [LICENSE](LICENSE).
