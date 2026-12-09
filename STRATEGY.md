# Strategy

## The objective rewrites the problem

`score = floor(F × e_w / peak_w)` in pBTC, where `F` is the final BTC and `e_w / peak_w` is the equity
at the worst drawdown point over its own high-water mark. So the score is

```
final BTC × (1 − worst drawdown)
```

and every trade pays 0.3% of the amount traded. Three consequences drive the whole design:

1. **The drawdown term is permanent and multiplicative.** Giving back 5% of the book costs 5% of the
   score forever, no matter how much BTC was made before or afterwards. Recovering that 5% costs
   more than 5% of drift, and the window is only three days long.
2. **Trading is a cost, not a source of edge.** A round trip on the full book costs ~0.6%. A signal
   has to beat that on a 15-minute bar, repeatedly, for three days, out of sample.
3. **Size multiplies both terms.** A position twice as large earns twice the drift *and* pays twice
   the drawdown. Since the drawdown penalty is subtracted from the whole score, the optimum sizes
   the position against the penalty — not against the drift.

That third point is the entire strategy. The engine is deliberately small so that it spends almost
nothing on fees and almost nothing on drawdown, and keeps the largest fraction of its score that a
position of this size can keep.

## The rule

* **Universe.** The harness sends ETH, SOL and RAY, quoted in BTC. BTC's own line is not sent. Only
  ETH is traded; the other two are never touched, so they can never contribute a fill or a fee.
* **Size.** `20%` of total holdings — the minimum the rules allow. Every trade must be at least 20%
  of holdings, so 20% is also the smallest position the ledger permits. This is the only size at
  which the bot is legal and cheap at the same time.
* **Entry gate.** Issue the buy on the first step `k >= 2` at which ETH's close is above its own
  96-step simple moving average (24 hours of 15-minute bars), computed from closes the bot has
  already seen up to and including step `k`. The fill happens at step `k+1`'s open.
* **Fallback entry.** If the gate has not opened by step 120, buy unconditionally at step 120. This
  guarantees at least one filled trade — a hard requirement for a valid entry — in every window,
  including windows that spend the whole time below the average.
* **Exit.** Once in, sell the full position at the first close that is either
  * more than 100 basis points below the entry price, or
  * below the lowest close of the previous 24 steps (a 6-hour breakdown).
* **No re-entry.** After the exit the bot holds cash to the end. One round trip, ~0.6% in fees, and
  nothing at all if the exit never fires.

Entry uses `closes[0..k]` and the exit uses `closes[0..k]`; both fill at `k+1`'s open. Nothing in the
rule reads a future candle.

## Why 20% and not more

185 overlapping three-day windows of real Binance 15-minute data (2025-06 → 2026-12), each scored
through the real ledger, with the same entry gate and exit:

| exposure | mean score | min | p10 | max | median rank pct | avg drawdown | trades |
|---|---|---|---|---|---|---|---|
| **ETH 20%** | **0.9969** | **0.9924** | **0.9950** | 1.0062 | **1.8%** | **0.20%** | 2.0 |
| ETH 30% | 0.9954 | 0.9886 | 0.9925 | 1.0092 | 1.8% | 0.30% | 2.0 |
| ETH 40% | 0.9938 | 0.9847 | 0.9900 | 1.0123 | 3.0% | 0.41% | 2.0 |
| ETH 50% | 0.9923 | 0.9810 | 0.9875 | 1.0154 | 4.7% | 0.51% | 2.0 |
| ETH 60% | 0.9908 | 0.9772 | 0.9850 | 1.0185 | 6.5% | 0.61% | 2.0 |
| ETH 80% | 0.9877 | 0.9696 | 0.9800 | 1.0248 | 10.1% | 0.81% | 2.0 |
| ETH 100% | 0.9846 | 0.9621 | 0.9750 | 1.0310 | 14.8% | 1.01% | 2.0 |
| ETH 20 + SOL 20 | 0.9936 | 0.9868 | 0.9901 | 1.0126 | 4.1% | 0.40% | 4.0 |
| ETH 20 + SOL 20 + RAY 20 | 0.9894 | 0.9748 | 0.9832 | 1.0179 | 7.7% | 0.70% | 6.0 |

Mean, minimum and p10 all fall monotonically as exposure rises, and so does the rank percentile.
Only the maximum improves — the upside of size is real, but it is a thin right tail bought with a
thick left one, which is exactly the trade the `(1 − D)` term is there to refuse.

Two things make this a comfortable choice rather than a tuned one:

* **It sits on a boundary.** 20% is the smallest legal trade, so the optimum is at the edge of the
  allowed set. There is no interior peak to have landed on by luck.
* **The gap is not marginal.** Going from 20% to 50% loses 0.0046 of mean score and moves the
  median rank percentile from 1.8% to 4.7%.

The multi-asset rows are the same argument in another form: three 20% positions cost three fees and
reintroduce the drawdown the size limit was avoiding. Two small positions are not safer than one
small position — they are the same bet bought twice, plus fees.

## Why a single small position, not a basket

The three names are the same trade. Measured on the real series (daily returns, same span):

| pair | correlation |
|---|---|
| BTC / ETH | 0.85 |
| ETH / SOL | 0.89 |

Diversifying across them therefore does not reduce risk much; it mostly multiplies fees. A 50/25/25
basket is close to a single 100% long with extra steps, and it shows in the drawdown: 1.92% on the
dev window against 0.20% for the 20% position.

## Why the exit is a breakdown *and* a stop

Same 185 windows, 20% ETH, gate held fixed:

| exit | mean | min | p10 | max | median rank pct | avg drawdown | trades |
|---|---|---|---|---|---|---|---|
| none (hold to the end) | 0.9941 | 0.9641 | 0.9851 | 1.0128 | 4.1% | 0.50% | 1.0 |
| stop at −100 bp only | 0.9955 | 0.9877 | 0.9915 | 1.0128 | 2.4% | 0.37% | 1.5 |
| stop at −200 bp only | 0.9949 | 0.9837 | 0.9885 | 1.0128 | 3.0% | 0.43% | 1.3 |
| 24-step breakdown only | 0.9969 | 0.9921 | 0.9950 | 1.0062 | 1.8% | 0.20% | 2.0 |
| **breakdown 24 + stop 100** | **0.9969** | **0.9924** | 0.9950 | 1.0062 | 1.8% | 0.20% | 2.0 |
| breakdown 48 + stop 100 | 0.9963 | 0.9892 | 0.9935 | 1.0117 | 1.2% | 0.26% | 1.9 |
| breakdown 96 + stop 100 | 0.9960 | 0.9886 | 0.9925 | 1.0128 | 2.4% | 0.32% | 1.8 |

The breakdown is what earns the score: it leaves before a decline becomes a drawdown, and it does so
without needing the position to be losing yet. The 100 bp stop is the backstop for the case the
breakdown is slow to react to — it takes the worst case from 0.9921 to 0.9924 and cannot fire without
the position already being down a full percent.

The stop threshold itself barely matters: 50 bp, 100 bp and 200 bp all land within 0.0003 of mean and
0.0003 of the worst case. A parameter that flat is not fitted to anything.

## Why the entry gate

The gate earns its place by avoiding entries into a falling market, where the only outcomes are the
stop or the breakdown — both small losses. Over the 185 windows it is worth about 0.0005 of mean score
and it removes the worst tail (0.9877 → 0.9924). Other gate families and widths — `sma48`, `brk48`,
`mom32` — all land inside 0.0005 of `sma96`, so the exact form is not load-bearing; what matters is
*not entering into weakness*. The unconditional fallback at step 120 sits well after the gate would
have opened in a normal window, so it never competes with the gate — it only guarantees the required
fill when the window is genuinely below its own average for the whole replay.

## Out-of-sample evidence

The kit's own practice window is **real market data** — it is the 2026-12-01T00:15Z →
2026-12-04T00:00Z slice of the real series (return correlation 0.868 with the same slice fetched
independently from Binance). Rather than tune on that one 288-step path, the rule was fixed against
185 overlapping real windows and then checked against the kit's own driver.

### Head-to-head against the previously published version

Same 185 real windows, shipped basket (50/25/25, 350 bp portfolio trail) versus this bot:

| | mean | min | p10 | max | windows won |
|---|---|---|---|---|---|
| **this bot (20% ETH)** | **0.9969** | **0.9924** | **0.9950** | 1.0062 | **154 / 185 (83.2%)** |
| previous basket | 0.9653 | 0.9039 | 0.9257 | 1.0743 | 31 / 185 |

The basket wins only in the windows that rally hard enough for a 100%-equivalent long to pay for its
own drawdown, and in those it wins big (up to 1.0743). Everywhere else it gives back more than it made.
The distribution matters more than the mean here: this bot is between 0.9924 and 1.0062 in *every*
one of the 185 windows, while the basket spans 0.9039 to 1.0743.

### Driven through the actual kit ledger and grader

Official kit grader (`--driver process`), plus five hand-built regimes, the kit's missing-candle
window, and 24 block bootstraps of the dev series — 31 scenarios, each a full 288-step replay of the
shipped file through the real ledger:

| scenario | score | final | drawdown | trades | rejections |
|---|---|---|---|---|---|
| dev | 0.9964 | 0.9985 | 0.20% | 2 | 0 |
| chop (sideways) | 0.9917 | 0.9958 | 0.42% | 2 | 0 |
| selloff (alts bleed) | 0.9966 | 0.9983 | 0.17% | 2 | 0 |
| trend (strong up) | 0.9930 | 0.9965 | 0.35% | 2 | 0 |
| flash crash | 0.9915 | 0.9958 | 0.42% | 2 | 0 |
| blow-off (parabolic) | 1.0391 | 1.0604 | 2.01% | 2 | 0 |
| gaps (missing candles) | 0.9936 | 0.9968 | 0.32% | 2 | 0 |

* 24 bootstraps: mean 1.0002, p10 0.9949, min 0.9932, max 1.0193.
* All 31: mean 1.0003, p10 0.9932, **worst score 0.9915**, **worst drawdown 2.01%**, minimum 2
  trades, **zero rejected orders, zero stderr bytes**.

**The dev score went down on purpose.** The previous version scored 1.0655 on the dev window; this one
scores 0.9964. The dev window is a rally, and a 20%-sized position cannot compete with a
100%-equivalent long inside a rally. 88.6% of dev-window entries score at least 1.0, so the dev score
is close to useless as a guide to how an entry ranks. What generalises is the shape of the
distribution, and this bot trades a lower ceiling for a floor that is 2% shallower — which is the
right trade when the score is a product and the drawdown term is permanent.

## Lockstep and accounting

* `main.ts` reads stdin in chunks, splits on newlines, and answers **exactly one line per line in**,
  written immediately and flushed. A trailing partial line at EOF is answered once; nothing is
  written after EOF.
* Cash and quantities are `BigInt` pBTC and `BigInt` 10⁻¹² units. `value(q, p)` is `q × p / 10¹²`
  floor; the fee is `× 9970 / 10000` floor, both in `BigInt`, so no rounding can depend on the
  platform.
* The bot mirrors the ledger's own fill rules rather than approximating them: a buy that fills at the
  next open reduces cash by the spend and credits `floor(floor(spend × 9970/10000) × 10¹² / open)`
  units; a sell is sized from the close the decision was made on and capped at the position.
* An order that is not filled at the next step is dropped, not carried.
* Unknown assets, malformed JSON, non-integer or non-positive prices are answered `hold`. No input
  can make the bot throw, and nothing is ever logged to stderr.
* No clock, no randomness, no files, no network. Two runs over the same candles are byte-identical,
  over the dev window and over the gaps window (864/864 and 813/813 lines identical, 0 bytes stderr).

## Robustness notes

* **Dust.** If a partial sale ever left a position under the 20% band, a later `sell 100` still clears
  it — the ledger sells the whole position when the requested amount meets or exceeds it.
* **Missing candles.** An asset with no candle at a step gets no line, and its last close still marks
  the position. The `gaps` window above trades its 2 fills and exits cleanly with 0 rejections.
* **Guaranteed fill.** Requested size is `floor(E × 20 / 100)`, which is always within cash after one
  round trip's fees, and the step-120 fallback means the gate cannot leave the bot without a trade.
  Verified: 0 no-fill windows out of 185, and 2 trades in all 31 kit scenarios.
* **Anti-overfitting.** Four parameters, each chosen on a plateau or a boundary, none fitted to the
  dev window: size at the legal minimum (boundary), gate width flat within 0.0005 across 48–96 steps
  (plateau), stop at 100 bp flat across 50–200 bp (plateau), breakdown window the only interior choice
  and it sits inside a 0.0006 band. The rule was evaluated on 185 real windows before being run
  through the kit, not after.
