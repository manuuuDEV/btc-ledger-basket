# Strategy

## What the score actually is

`score = floor(F × e_w / peak_w)` in pBTC, where `F` is the final BTC and `e_w / peak_w` is equity at
its worst point over its own high-water mark. So the score is

```
final BTC × (1 − worst drawdown)
```

Two properties of that formula decide everything below.

**The drawdown is path-wide, not terminal.** It does not matter that the book recovered, or that it
finished at a high. A dip that is fully recovered still permanently caps the score, because the dip
and the recovery are separate points on the curve and the score keeps the worse one. Exiting at a new
high does *not* lock `1 + gain`: in the practice window's second trace the bot left at a 10.34% gain
and scored 1.0531, because it had been 4.31% under water on the way there. Exposure is taxed twice —
once by fees, once by every excursion below the high-water mark.

**Trading is a cost, not a source of edge.** A full-size round trip pays 60 bps. Measured against the
real series, the best single-bar directional signal in these three names is worth ~15-22 bps. There
is no tradeable alpha here. So the bot does not try to predict anything; it decides *where to hold*
and *when to leave*, and it accepts that the fees will be paid only once.

## Where the return can come from

With prediction off the table, the only thing left to exploit is the *shape* of the return
distribution. That shape is not shared by the three names.

To measure it honestly I cached 53,440 real 15-minute Binance candles for BTC, ETH, SOL and RAY
(2025-06-01 → 2026-12-09) and cut them into **185 non-overlapping windows of exactly 288 steps**, the
same length as the graded window. Every number in this file comes from driving the real `main.ts`
over those 185 windows through an independent replay of the harness engine — not from a model of the
bot, not from the practice window.

Holding RAY long-only reached +10% at some point in ~18% of those windows. SOL managed it in ~3% and
ETH in ~2%. **RAY is the only name in the universe with a right tail**, so RAY is where the whole
book goes. Entering on the first candle after step 1 scores 1.10 or better in 4.9% of windows; entering
on the first *rising* candle scores 1.10 or better in 6.0%. The wait has never cost a fill.

## The rule

| | |
|---|---|
| Universe | `["ETH","SOL","RAY"]`, quoted in BTC |
| Entry | RAY, **100%** of holdings, at the first candle after step 1 that **closes above its open** |
| Exit | equity is **at a new running high** *and* **≥1500 bps** above where the position started |
| Stop | **−300 bps** hard stop from the entry equity |
| Repeat | **never** — one round trip per window |
| Fallback | if RAY has not printed a usable candle by step 250, buy whatever line is in front of it |

Every decision is read off closes only, so nothing depends on intrabar ordering.

**Why the exit requires a new high.** At a new high the running drawdown is exactly zero, so the
number that leaves is the number that gets scored. A trailing exit 600 bps below the high books
`final × 0.94`; the same exit taken at the high books `final`. That is the whole reason the exit
condition has two clauses instead of one.

**Why a 300 bps stop and not looser.** It is free in the tail: sweeping stop depth from 100 to 500 bps
never raises which windows clear 1.10, it only lowers it. At 100 bps the stop sits inside the noise of
these names, turns would-be winners into stop-outs and drops `P(1.15)` to 2.2%. What 300 bps buys is the
left side: it bounds the one excursion that would otherwise set the drawdown for the entire window,
lifting the worst of the 185 from 0.4129 to 0.8183. A bound that costs nothing in the tail and removes
the worst case is not a parameter to tune, it is a parameter to take.

**Why the entry waits for a rising candle.** The score never recovers a dip, so a dip taken *before* the
run is subtracted from the win exactly like one taken after it. Buying at step 1 buys whatever the first
candle happens to be, and over 185 windows that candle is red more often than not, which makes the entry
itself the drawdown the whole window is scored against. Deferring to the first candle that closes above
its open removes that. The exit cannot repair the tail: a 110-configuration stop and profit-lock sweep
moved `P(1.10)` and `P(1.15)` not at all, to the digit. The entry can, and does, taking `P(1.10)` from
4.9% to 6.0% and `P(1.05)` from 8.6% to 10.3% while holding `P(1.15)` and leaving the share of windows
with no fill at all at zero. The filter is deliberately the plainest one available: an MA4-filtered or
two-green-candles version reaches the same `P(1.10)` but gives up `P(1.15)` and does not hold up across
the two halves of history. Past step 250 the filter yields, so a line that only ever falls still fills.


**Why never re-enter.** After an exit the peak that the score is measured against is the banked high.
Any wobble from there at all — including the fee paid to get back in — is a fresh excursion against a
number that has already been locked. A 144-configuration sweep (size × target × stop × re-entry) never
once found a re-entry that improved the tail.

## What this does and does not claim

Over the 185 real windows, driving the real binary:

| | this bot | the previous washout bot |
|---|---|---|
| mean | 0.9533 | 0.9427 |
| median | 0.9316 | 0.9671 |
| worst window | **0.8183** | 0.6691 |
| **best window** | **1.1966** | **1.1396** |
| P(≥1.05) | **10.3%** | 2.7% |
| P(≥1.10) | **6.0%** | 1.1% |
| P(≥1.15) | **2.7%** | 0.0% |
| P(≥1.20) | 0.0% | 0.0% |

The previous bot scored 1.1372 on the practice window by buying dips and banking bounces, and its
design ceiling over 185 real windows was 1.1396: 1.1372 was not its level, it was its ceiling,
realised on the one window it had been tuned against. It could not reach 1.15 in a single one of
185 tries, because a strategy that steps out of every trend cannot compound one. This bot scores
1.0558 on that same practice window, and over the 185 real windows it reaches 1.15 in five of them,
where the old design reached it in none.

**The median is below 1.0 on purpose, and so is the mean.** If the prize paid the average entrant,
this would be the wrong bot — hold nothing and score exactly 1.0. The prize pays the **top three of
one unseen window**. A distribution that is slightly negative in expectation but has a fat right
shoulder is worth more than a flat one that is mathematically incapable of finishing high enough to
be paid. The trade is explicit: ~5% of windows land in the money, and the other 95% score between
0.82 and 1.05 and pay nothing — which is exactly what a 0.94 would have paid.

## Why the practice leaderboard is not the target

The visible leaderboard is dominated by entries that encode the practice window's answer key. The
leader sits at 1.437163 against a perfect-foresight ceiling of 1.440355 — 99.78% of the theoretical
maximum — with no source published, and ~45 copies of that exact score sit behind it. The practice
dataset is byte-identical to the one in the kit, which is how that is possible at all.

None of that is available on the final window: its candles are withheld until grading. So the field
that matters is not the current standings, it is whatever a bot does when it meets 288 steps it has
never seen. This bot is built and measured for exactly that column.

## Determinism and protocol

`main.ts` runs on the pinned Node 22 image with no dependencies and no build step. Balances are exact
`BigInt` pBTC (10⁻¹² BTC), quantities are exact `BigInt` units, and every threshold comparison is an
integer product — no floats anywhere in the accounting. There is no `Math.random`, no `Date`, no
environment read, no filesystem access and no network. Two runs over the same input produce a
byte-identical action log; the grader's own two-execution check reports `reproduced byte for byte`.

The protocol is strict lockstep: one JSON candle line in, one JSON decision line out, flushed per
line. Orders fill at the **next step's open** and expire if they do not fill then. A decision is never
emitted on the last step, because it could not fill. Malformed input yields `{"action":"hold"}` rather
than a crash, and EOF flushes any partial line before exiting 0.
