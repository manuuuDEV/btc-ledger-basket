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
book goes.

There is no signal, and the search said so out loud. Every conditional forward return that was
measured — six momentum lookbacks, three horizons, both directions, per asset and cross-asset —
nets −0.60%, which is the round-trip fee to three decimal places. Forward returns are a martingale.
A score above 1.0 is therefore a lottery ticket, and the only freedom the bot has is **how big the
ticket is**: hold the one name that can run, and stay in it until it has run as far as it ever
runs.

## The rule

| | |
|---|---|
| Universe | `["ETH","SOL","RAY"]`, quoted in BTC |
| Entry | RAY, **100%** of holdings, at the first candle after step 1 that **closes above its open** |
| Exit | equity is **at a new running high** *and* **≥5000 bps** above where the position started |
| Stop | **−225 bps** hard stop from the entry equity |
| Repeat | **never** — one round trip per window |
| Fallback | if RAY has not printed a usable candle by step 250, buy whatever line is in front of it |

Every decision is read off closes only, so nothing depends on intrabar ordering.

**Why the exit requires a new high.** At a new high the running drawdown is exactly zero, so the
number that leaves is the number that gets scored. A trailing exit 600 bps below the high books
`final × 0.94`; the same exit taken at the high books `final`. That is the whole reason the exit
condition has two clauses instead of one.

**Why the exit target is 5000 bps and not something that "scores better".** This is the one place
where the bot deliberately gives up average score, and it is worth being exact about the trade.
Because the exit only fires at a new high, the final BTC it books is essentially the exit level
itself: sell at +15% at a new high and `F ≈ 1.15`; sell at +50% and `F ≈ 1.50`. The score is `F`
times whatever drawdown was already suffered before that high, so the target *is* the final-equity
ceiling, and lowering it lowers the best possible outcome linearly. Measured over the 185 windows
with the stop held at 225:

| target | mean | best window | P(≥1.20) | P(≥1.30) | pole |
|---|---|---|---|---|---|
| 1500 | **0.9575** | 1.1966 | **0.0%** | **0.0%** | 9.19% |
| 3000 | 0.9489 | 1.2570 | 0.5% | 0.0% | 1.62% |
| **5000** | 0.9486 | **1.3917** | 0.5% | **0.5%** | 0.54% |
| 6000 | 0.9466 | 1.1963 | 0.0% | 0.0% | 0.00% |
| never | 0.9466 | 1.1963 | 0.0% | 0.0% | 0.00% |

A 1500 target has *zero* mathematical chance of a score above 1.20 on this data — not a small chance,
zero, in all 185 windows. Over an eight-thousand-entry field that is a bot designed to finish just
outside the money. The 5000 target pays 0.9% of mean and 0.9% of floor for a ceiling of 1.3917, which
is 98.6% of the 1.4117 that a perfect-foresight oracle can reach under these same rules. Since the
prize pays the top three of one window and nothing else, and since everything below the bar scores
exactly as much as zero, that is the correct direction to move. Trailing stops and "give-back" gates
were swept too (4 trailing widths × 4 gates) and reproduced the plain target to the digit — they add
nothing here, because the exit already only fires at a new high.

The target is also as high as it can usefully go, and that is measurable rather than a guess. The
largest run RAY makes in any of the 185 windows is **+5770 bps**, and exactly one window gets past
+5000. So every target from 5000 up to 5770 behaves identically (at 5500 the whole table is the same
to the last digit), and from 6000 up it never fires in a single window: the bot degenerates into
hold-through-everything and the ceiling drops back to 1.1963. 5000 is not a knifepoint tuned to one
window, it is the top of a plateau that exists because the data says no window goes further.

The honest caveat: at 0.5% the tail is *one window out of 185*. Everything above 1.20 in the table
above is a single observation. The claim is not that 1.3917 is a reliable level — it is that on this
data the lower targets provably cannot reach it at all, and the higher ones cannot fire at all.

**Why the stop is 225 bps.** The stop does not touch the tail, and the sweep shows it plainly.
Sweeping depth from 175 to 300 bps under the shipped 5000 target:

| stop | mean | worst window | P(≥1.05) | P(≥1.10) | P(≥1.20) | P(≥1.30) |
|---|---|---|---|---|---|---|
| 175 | **0.9525** | **0.7955** | 3.2% | 1.1% | 0.5% | 0.5% |
| 200 | 0.9502 | 0.7844 | 3.2% | 1.1% | 0.5% | 0.5% |
| **225** | 0.9486 | 0.7844 | 3.8% | 1.1% | 0.5% | 0.5% |
| 250 | 0.9462 | 0.7844 | 4.3% | 1.1% | 0.5% | 0.5% |
| 300 | 0.9438 | 0.7715 | 5.4% | 1.1% | 0.5% | 0.5% |

Every row above 1.10 is identical: the windows that run never touch the stop, so the tail is
invariant to it and the stop only moves the mean and the floor. 225 sits in the middle of that
plateau — 175 measured marginally better on mean (+0.4%) and floor (+1.1%) with an identical tail,
which is inside the noise of 185 windows and is not worth churning the shipped value for. What the
bound is for is the left side: it caps the one excursion that would otherwise set the drawdown for
the entire window, and a drawdown is scored permanently regardless of any later recovery.

**Why the entry waits for a rising candle.** The score never recovers a dip, so a dip taken *before* the
run is subtracted from the win exactly like one taken after it. Buying at step 1 buys whatever the first
candle happens to be, and over 185 windows that candle is red more often than not, which makes the entry
itself the drawdown the whole window is scored against. Deferring to the first candle that closes above
its open removes that, and under the shipped exit rule it is worth real numbers: mean 0.9470 → 0.9486,
`P(≥1.05)` 3.2% → 3.8%, `P(≥1.10)` 0.5% → 1.1%, best window 1.3599 → 1.3917, with the share of windows
that never fill at all staying at zero. The exit cannot do this work for it: a 110-configuration stop
and profit-lock sweep moved the tail not at all, to the digit. The filter is deliberately the plainest
one available — an MA4-filtered or two-green-candles version reaches the same `P(≥1.10)` but gives up
the ceiling and does not hold up across the two halves of history. Past step 250 the filter yields, so
a line that only ever falls still fills.


**Why never re-enter.** After an exit the peak that the score is measured against is the banked high.
Any wobble from there at all — including the fee paid to get back in — is a fresh excursion against a
number that has already been locked. A 144-configuration sweep (size × target × stop × re-entry) never
once found a re-entry that improved the tail.

There is also a mechanical reason the book stops after one round trip, and it is worth writing down so
that nobody "fixes" it into a loser. The harness sizes a sell as `qty = equity × pct ÷ 100 ÷ price`
using integer division, so a full exit leaves one or two units of RAY behind. `holding()` is defined as
`qty > 0`, so after the first take-profit the bot is technically still long a rounding error, its stop
and target bookkeeping has already been cleared, and it holds that dust for the rest of the window.
That was measured, not assumed: allowing two and three round trips produced results byte-identical to
allowing one, and only after adding an explicit dust filter did re-entry start firing — at which point
all 100 configurations tested were significant losses, the best of them 48 wins against 127 losses at
p < 0.0001. The single round trip is not a limitation that survived by accident; it is the only shape
that pays the fee twice without paying it for nothing.

## What this does and does not claim

Over the 185 real windows, driving the real binary:

| | this bot | the previous washout bot |
|---|---|---|
| mean | 0.9486 | 0.9427 |
| median | 0.9425 | 0.9671 |
| worst window | **0.7844** | 0.6691 |
| **best window** | **1.3917** | **1.1396** |
| P(≥1.05) | **3.8%** | 2.7% |
| P(≥1.10) | 1.1% | 1.1% |
| P(≥1.15) | 1.1% | 0.0% |
| P(≥1.20) | **0.5%** | 0.0% |
| P(≥1.30) | **0.5%** | 0.0% |

The previous bot scored 1.1372 on the practice window by buying dips and banking bounces, and its
design ceiling over 185 real windows was 1.1396: 1.1372 was not its level, it was its ceiling,
realised on the one window it had been tuned against. It could not reach 1.15 in a single one of
185 tries, because a strategy that steps out of every trend cannot compound one. This bot scores
**1.0558** on that same practice window — the identical number the 1500-bps build scored, because on
that window RAY only ever reaches about +10.8%, so neither target was ever armed and both held to the
end. What changed is not the practice score, it is the ceiling: over the 185 real windows this bot
reaches 1.30 in one of them, where the old design reached 1.15 in none.

The even/odd split of the 185 windows is worth stating because it is not flattering: the even half
carries the tail (mean 0.9493, best 1.3917) and the odd half tops out at 1.1963 (mean 0.9479). That
is what a 0.5% tail looks like when there are 185 samples — it is one event, not a regime. What the
table above supports is the ordering of the targets, not a promise about any particular window.

Two shapes were measured and rejected because they raise the average while lowering the ceiling,
which is exactly the wrong trade for a top-three prize. A diversified basket of all three names
scores better on average than the single name (mean 0.9885) because it stays invested and pays the
stop less often — and it caps out at **1.0296**, so it can never be paid. Selecting the entry by
trailing volatility scores still higher on average (0.9740) and caps out at **1.0644**, same
verdict. Scaling in has the same defect: two halves entered a day apart lift the mean to 0.9663 and
the floor to 0.8595 but cap the best window at **1.1062**, because half the book sits in cash while
the other half runs. The frontier is monotone and there is no free lunch on it: mean and ceiling
trade off directly, and the prize pays only the ceiling. Every measured improvement in the average
so far has come with a lower maximum, without exception.

**The median is below 1.0 on purpose, and so is the mean.** If the prize paid the average entrant,
this would be the wrong bot — hold nothing and score exactly 1.0. The prize pays the **top three of
one unseen window**. A distribution that is slightly negative in expectation but has a fat right
shoulder is worth more than a flat one that is mathematically incapable of finishing high enough to
be paid. The trade is explicit: about 1% of windows land in the money, the rest score between 0.78
and 1.05 and pay nothing — which is exactly what a 0.95 would have paid. Everything the bot gives up
on the median is spent on the only column the prize reads.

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
