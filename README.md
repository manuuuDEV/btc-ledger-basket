# BTC Ledger - RAY tail bot

A deterministic entry for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![BTC Ledger bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Leaderboard rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Prize reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty page: <https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4>

## What it does

Puts the whole book on the one name with a right tail, and leaves at a locked high.

* **Entry.** Buys **RAY** at **100% of holdings** on the first step the window allows. RAY reached
  +10% within the window in ~18% of 185 real windows; SOL in ~3% and ETH in ~2%. It is the only
  tradeable tail in the universe, so nothing else is bought.
* **Exit.** Sells the whole position when equity is **at a new running high** *and* at least
  **1500 bps** above where the position started. At a new high the running drawdown is zero, so the
  number that leaves is the number that gets scored - a trailing exit 600 bps *under* the high books
  `final x 0.94` instead of `final`.
* **Stop.** A **-300 bps** hard stop. It costs nothing in the tail (4.9% of windows reach 1.10 with
  it and 4.9% without) and it moves the worst window from 0.41 to 0.82.
* **One round trip.** It never re-enters. After an exit the peak the score is measured against is the
  banked high, so a second trip can only subtract from a number that is already locked.
* **Fallback.** If RAY has not printed a usable candle by step 250 it buys whatever line is in front
  of it, because the competition requires at least one filled trade.

Every decision reads closes only, so nothing depends on intrabar ordering.

## Why this shape

`score = final BTC x (1 - worst drawdown)`. The drawdown is the worst ratio of equity to its own
running peak **anywhere on the path**, not the ratio at the end, so a dip that is fully recovered
still permanently caps the score. And a round trip costs 60 bps while the best 15-minute signal in
these three names is worth ~15-22 bps: **there is no tradeable alpha here**. What is left is
exposure shape - hold the name whose distribution has a right shoulder, and bank the shoulder once.

The prize pays the **top three of one unseen window**. So the target is not the mean, it is the tail.

## Measured on 185 real windows

53,440 real 15-minute Binance candles (2025-06-01 to 2026-12-09) cut into **185 non-overlapping
288-step windows** - the same length as the graded window. The shipped `main.ts` was driven over
every one of them through an independent replay of the harness engine:

| | this bot | the previous washout bot |
|---|---|---|
| mean | 0.9510 | 0.9427 |
| median | 0.9308 | 0.9671 |
| worst window | 0.8183 | 0.6691 |
| **best window** | **1.2043** | **1.1396** |
| P(>= 1.05) | 8.6% | 2.7% |
| P(>= 1.10) | **4.9%** | 1.1% |
| P(>= 1.15) | **2.7%** | 0.0% |
| P(>= 1.20) | 0.5% | 0.0% |

The previous bot scored 1.1372 on the practice window. Over 185 real windows its **best possible**
result was 1.1396, so that number was its ceiling, not its level - it could not clear 1.15 once in
185 attempts, because a rule that buys dips and banks bounces cannot stay in a trend it keeps
stepping out of. This bot trades 3.6 points of median for a distribution that has a right shoulder
at all: three windows above 1.15 and one at 1.204, against none.

**The median below 1.0 is deliberate.** If the prize paid the average entrant, holding nothing and
scoring 1.0 would win. It pays the top three of a single unseen window, where ~5% of windows land in
the money and the rest score 0.82-1.05 and pay nothing - which is exactly what a safe 0.94 pays.

Full reasoning and every measurement are in [STRATEGY.md](STRATEGY.md).

## Protocol

`main.ts` speaks the kit's lockstep protocol on stdin/stdout: one JSON candle line in, exactly one
JSON decision line out, flushed per line.

```
{"asset":"ETH","t":1764548100000,"open":"31250000000","high":"...","low":"...","close":"...","volume":"0"}
{"action":"hold"}
```

* Line in, line out. Nothing is written after the last input line; EOF flushes any partial line and
  exits cleanly.
* Balances are exact `BigInt` pBTC (10^-12 BTC) and quantities exact `BigInt` of 10^-12 units. Every
  comparison is an integer product - no floating point anywhere in the accounting.
* A pending order records the name it was decided on and fills only on **that name's** next open,
  exactly as the ledger fills per name. An order not filled at the next step is dropped, not carried.
* No decision is emitted on the last step, because it could not fill.
* No randomness, no clock reads, no environment lookups, no file or network I/O. Two runs of the same
  input produce byte-identical output (864/864 lines answered, 0 bytes on stderr).
* A line that is not an expected asset or not a plain integer price string is answered with `hold`.
  A missing candle is simply a step the bot does not see for that name, which is safe.

## Run it

Node 22 or later (the harness runs the file with type stripping, so no build step and no
`package.json` are needed):

```sh
node main.ts < candles.ndjson
```

Local grading against the official dev window:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process --worktree
```

Measured on the official dev window: **2 trades** (RAY buy, RAY sell), **0 of 864** decisions
rejected, worst drawdown 3.5779%, and the grader's two executions reproduced byte for byte.

The dev window is a single draw and the bot stops out on it at 0.9297 - that is the design working as
measured, not a regression. The practice score is one sample; the 185-window table above is the
distribution it comes from.

## Stress behaviour

The shipped file itself, driven over real windows and synthetic scenarios:

| scenario | score | keep | trades |
|---|---|---|---|
| real 288-step windows (median of 13) | 0.9295 | 0.9619 | 2 |
| real windows, p10 | 0.8723 | 0.9196 | 2 |
| sideway chop | 1.0273 | 0.9391 | 1 |
| strong trend | 1.1583 | 0.9986 | 2 |
| deterministic +/-0.4% perturbation | 1.0481 | 0.9537 | 1 |
| flash crash in the middle | 0.8447 | 0.9049 | 2 |
| persistent sell-off (-0.5%/step) | 0.9217 | 0.9593 | 2 |

Every scenario answers every line, is never rejected, and always fills at least once. The two
adversarial rows are where the one-round-trip rule earns its place: the previous bot scored 0.6835 on
the sell-off and 0.7371 on the crash, because it kept buying into a falling market. A bot that cannot
re-enter cannot compound a loss.

## License

MIT - see [LICENSE](LICENSE).
