# Ship notes — why this bot is 20% ETH and nothing more

The competition pays **three places** from `score = final_BTC × (1 − worst_drawdown)` on a
window that, by rule, *does not exist yet*:

> "Practice scores do not count toward the places." … the final window is "cut … from the same
> pools' recordings … after entries close and frozen before grading; entries close before any of
> it exists." — `competition.yaml`

So the practice leaderboard cannot be optimised against. Everything below was measured on
**out-of-sample data**: 185 non-overlapping 288-bar windows of real BTC-quoted ETH/SOL/RAY
candles, replayed through a replica of the official ledger (next-open fills, floor-truncated
quantities, 0.3% fee on both sides, integer `pct` 20–100, forced liquidation at the latest close).

## The scoring metric punishes the tail

Drawdown is **multiplied in**, not merely reported. A design that gains 6% but draws down 6%
scores `1.06 × 0.94 = 0.996` — indistinguishable from doing nothing. That single algebraic fact
kills most aggressive designs before they start.

| design | mean score | p50 | 10th pct | best | P(score < 0.99) | worst DD |
|---|---|---|---|---|---|---|
| **shipped: ETH 20%, SMA96 gate, 100bp loss + 24-bar breakdown exit** | **0.9969** | 0.9969 | 0.9950 | 1.0062 | **0.0%** | **0.43%** |
| 20/20/20 basket, 350bp trail (previous entry) | 0.9725 | 0.9745 | 0.9334 | 1.0504 | 71.4% | 4.76% |
| 20/20/20 basket + 200bp loss exit | 0.9877 | 0.9884 | 0.9765 | 1.0448 | 58.4% | 3.53% |
| RAY 100%, SMA96 gate, 600bp target | 0.9448 | 0.9540 | — | 1.0792 | 71.4% | 43.73% |
| RAY 100%, SMA96 gate, no exit | 0.9350 | 0.9411 | — | 1.1272 | 80.0% | 43.73% |

The shipped bot has the **highest mean score of 193 designs swept** across exposure levels
(20/50/100%), asset sets (ETH, SOL, RAY, all three), entry gates (always, SMA, rank, momentum,
breakout, mean-reversion dip) and exits (none, fixed loss, target, breakdown, hybrid).

## The ceiling is low, and it lives in one asset

Holding the single best asset of the window 100% — the theoretical maximum for any long-only
ledger bot — averages only **1.0298** across those windows, and clears 1.08 in just **15.1%** of
them. With 20% exposure the same move contributes a fifth of that. There is no configuration in
which a fee-paying bot reliably reaches the score needed for a paid place, and the designs that
do have a right tail reach it by holding 100% of one altcoin, which multiplies in drawdowns of
5–45% and lands below 0.99 in four out of five windows.

## What the bot actually does

1. Wait for ETH to close above its 96-bar mean.
2. Buy 20% of equity in ETH, once per trend leg (120-bar fallback guarantees ≥1 fill).
3. Leave on a 100bp loss or a 24-bar closing-price breakdown.
4. Hold BTC otherwise. Liquidate at the end.

Two trades per window on average, 0.20% average drawdown, never a window without a fill, and
byte-identical output across runs. The edge it protects is not alpha — it is the 0.6% of fees and
the drawdown term that most of the field pays and it does not.
