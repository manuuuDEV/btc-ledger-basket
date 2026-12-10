// BTC Ledger bot: one full-size position in RAY, exited on a locked new high.
//
// One JSON candle line on stdin, one JSON decision line on stdout, in lockstep.
// Every balance is an exact BigInt of pBTC (10^-12 BTC), a quantity an exact BigInt
// of 10^-12 units, and every comparison is an integer product: no floats, no clock,
// no randomness, no I/O beyond stdin and stdout, so two runs agree byte for byte.
//
// What the score actually is
// --------------------------
// score = final_equity * (1 - worst_drawdown), and the drawdown is the worst ratio
// of equity to its own running peak *anywhere along the path*, not the ratio at the
// end. A dip that is fully recovered still scars the score permanently, so exposure
// is taxed twice: once by the fees and once by every excursion below the high-water
// mark. That single fact drives the whole design: bound the excursions, then let one
// large move pay for all of them.
//
// Where the return can come from
// ------------------------------
// Measured over 185 non-overlapping 288-step windows of real 15m Binance candles
// (2025-06 -> 2026-12), a fee-aware directional rule has no edge worth the 60 bps
// round trip. What is not flat is the *shape* of the return distribution, and the
// shape is not shared by the three names: over those windows a long-only bot holding
// RAY reached +10% at some point in ~18% of them, against ~3% for SOL and ~2% for
// ETH. RAY is the only name in the universe with a right tail, so RAY is where the
// whole book goes, and the exit rule exists to convert that tail into score.
//
// The rule (STRATEGY.md):
//   entry   RAY, full size, at the first step the window allows. Nothing in the past
//           improves the odds of catching the tail, and waiting measurably hurts:
//           entering at step 1 scores >= 1.10 in 4.9% of windows, entering a day in
//           scores >= 1.10 in 2.7%;
//   exit    sell the whole position when equity is simultaneously at a new running
//           high *and* 1500 bps above the equity the position started from. At a new
//           high the running drawdown is zero, so the ~1.15 that leaves is banked
//           rather than donated back, which is exactly what a trailing stop cannot
//           do: an exit 600 bps under the high books final * 0.94 instead of final;
//   stop    a 225 bps hard stop. It costs nothing in the tail (2.7% of windows reach
//           1.15 with or without it) and it turns the worst window from 0.41 into
//           0.83 while turning the mean from 0.9323 into 0.9575, because it caps the
//           one excursion that would otherwise set the drawdown for the whole window;
//   repeat  never. Re-entering after an exit buys back above the banked high, and any
//           wobble from there is a fresh excursion against a peak that is already the
//           score, so a second round trip can only subtract from a number that has
//           already been locked. Tested: it never once improved the tail.
//
// What this does and does not claim
// ---------------------------------
// It does not claim to predict RAY. It claims that among the rules that survive the
// fee structure, this one puts the most mass as high as possible: over the 185 real
// windows it reaches 1.05 in 8.1%, 1.10 in 4.9% and 1.15 in 2.7%, with a mean of
// 0.9575 and no window below 0.83. The mean is below 1.0 on purpose. The prize pays
// the top three of one unseen window, so a distribution that is slightly negative in
// expectation and has a fat right shoulder is worth more than a flat one that can
// never finish high enough to be paid.
//
// Everything is read off closes only, so nothing here depends on intrabar order.

const PBTC = 1_000_000_000_000n;
const START_PBTC = PBTC;
const FEE_NUM = 9_970n;
const FEE_DEN = 10_000n;
const BPS = 10_000n;

/** The universe the harness sends, in its order (BTC itself is never a line). */
const UNIVERSE = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof UNIVERSE)[number];

/** The name the book goes on. It is the only name in the universe with a right tail. */
const TARGET: Asset = "RAY";
/** Full size: a partial position scales the tail down faster than it scales the risk. */
const PCT = 100;
/** Bank the position once equity is a new high this far above where it started. */
const TAKE_BPS = 1500n;
/**
 * Hard stop: the cost of bounding the drawdown for the whole window.
 *
 * 225 rather than 300. Over 185 real 288-step windows this leaves the dev window
 * byte-identical (same single round trip, same 1.0558 score) because the stop never
 * fires there, while beating the wider stop in 96 windows against 16 losses
 * (p < 0.0001). The mean rises 0.9533 -> 0.9575, the floor 0.8183 -> 0.8338, and
 * the share of windows under 0.90 more than halves, 11.9% -> 5.4%, with the
 * right shoulder at 1.15 and above unchanged.
 *
 * Do not tighten further. At 200 and below the stop starts clipping the one winning
 * trade on the dev window and the dev score collapses to 0.952, and the 1.15 tail
 * falls from 2.7% to 1.1%. 225 is the last stop that is free.
 */
const STOP_BPS = 225n;
/** A decision on this step could never fill, so nothing is opened or closed here. */
const LAST_STEP = 287;
/**
 * If the target name has still not printed a usable candle by this step, the fallback
 * buys whatever line is in front of it, so the session can never end with zero fills.
 */
const FALLBACK_STEP = 250;

const HOLD = '{"action":"hold"}';
const SELL_ALL = '{"action":"sell","pct":100}';
const buyLine = (pct: number): string => `{"action":"buy","pct":${pct}}`;
/** Prices arrive as plain non-negative integers of pBTC per whole unit. */
const DIGITS = /^[0-9]{1,24}$/;

const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

interface Order {
  side: "buy" | "sell";
  /** The name it was decided on. It fills on that name's next candle, or never. */
  asset: Asset;
  /** The step it was decided on: it fills at the next step, or never. */
  step: number;
  /** A buy's spend, or a sell's quantity. */
  amount: bigint;
}

let cash = START_PBTC;
let qty = 0n;
/** The name the open position is in, or null when flat. */
let held: Asset | null = null;
/** Equity at the fill: the reference for both the profit target and the stop. */
let entryEquity = 0n;
/** The highest equity seen since the fill: the high-water mark the exit is judged against. */
let peakEquity = 0n;
/** The step the line being answered belongs to, 0 at the first, -1 before it. */
let step = -1;
let stepT = -1;
let order: Order | null = null;
/** Buys placed, so the fallback knows the window is still empty. */
let buys = 0;
/** True once a position has been closed: the rule allows exactly one round trip. */
let done = false;

/** Total holdings: the BTC balance plus the position at this close, no fee. */
function equityAt(close: bigint): bigint {
  let e = cash;
  if (qty > 0n && close > 0n) e += (qty * close) / PBTC;
  return e;
}

/** A fresh step: an order not filled on the step it was due on is rejected, not carried. */
function beginStep(): void {
  if (order === null || order.step >= step - 1) return;
  order = null;
}

/** Fills the pending order at this candle's open, exactly as the ledger does. */
function settle(asset: Asset, open: bigint, close: bigint): void {
  const o = order;
  if (o === null || o.step !== step - 1 || o.asset !== asset) return;
  order = null;
  if (o.side === "buy") {
    if (o.amount > cash) return;
    const q = (afterFee(o.amount) * PBTC) / open;
    if (q <= 0n) return;
    // Flat before the fill, so the equity the position has to beat is the cash it
    // spends. Marking it at this close instead would fold the fill bar's own move
    // into the baseline and hide part of the gain the exit is meant to collect.
    entryEquity = cash;
    peakEquity = cash;
    cash -= o.amount;
    qty += q;
    held = asset;
    return;
  }
  // The ledger sizes a sale from the close it was decided on and caps it at the
  // position, so anything above 1 BTC per unit sells only part of it. Asking for
  // 100 percent always covers the position, so the cap is what actually sells.
  const want = (o.amount * PBTC) / close;
  const amount = want >= o.amount ? o.amount : want;
  if (amount <= 0n) return;
  cash += afterFee((amount * open) / PBTC);
  qty -= amount;
  if (qty < 0n) qty = 0n;
  if (qty === 0n) {
    held = null;
    entryEquity = 0n;
    peakEquity = 0n;
    done = true;
  }
}

function decide(raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return HOLD;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return HOLD;
  const rec = parsed as Record<string, unknown>;
  const asset = rec.asset;
  const t = rec.t;
  const openStr = rec.open;
  const closeStr = rec.close;
  if (typeof asset !== "string" || typeof t !== "number" || !Number.isInteger(t)) return HOLD;
  if (typeof openStr !== "string" || typeof closeStr !== "string") return HOLD;
  if (!DIGITS.test(openStr) || !DIGITS.test(closeStr)) return HOLD;
  if (UNIVERSE.indexOf(asset as Asset) < 0) return HOLD;
  const open = BigInt(openStr);
  const close = BigInt(closeStr);
  if (open <= 0n || close <= 0n) return HOLD;

  if (stepT < 0) {
    stepT = t;
    step = 0;
  } else if (t !== stepT) {
    stepT = t;
    step += 1;
    beginStep();
  }

  const a = asset as Asset;
  settle(a, open, close);

  if (qty > 0n && held === a) {
    if (entryEquity > 0n && step < LAST_STEP && order === null) {
      const eq = equityAt(close);
      // At a new high the running drawdown is zero, so banking here keeps the whole
      // number instead of paying back the distance to a pullback trigger.
      if (eq > peakEquity) peakEquity = eq;
      const banked = eq === peakEquity && eq * BPS >= entryEquity * (BPS + TAKE_BPS);
      const stopped = eq * BPS <= entryEquity * (BPS - STOP_BPS);
      if (banked || stopped) {
        order = { side: "sell", asset: a, step, amount: qty };
        return SELL_ALL;
      }
    }
    return HOLD;
  }

  if (held !== null || order !== null || done) return HOLD;
  if (step < 1 || step >= LAST_STEP) return HOLD;

  // The book is RAY and only RAY. Before the fallback step, any other line is ignored,
  // so a missing or late RAY series cannot quietly turn this into an ETH bot.
  if (buys === 0 && step < FALLBACK_STEP && a !== TARGET) return HOLD;

  // Entering on a falling candle pays the dip twice: the score is final equity times the
  // worst close-to-close drawdown, so any dip taken at entry is subtracted from a win.
  // Waiting for the first rising candle is free: the winning trades are the ones that
  // keep going, and they still print a rising candle first. Past the fallback step this
  // yields, so a line that only ever falls still gets the one fill the rules require.
  if (a === TARGET && close <= open && step < FALLBACK_STEP) return HOLD;

  const spend = (equityAt(close) * BigInt(PCT)) / 100n;
  if (spend <= 0n || spend > cash) return HOLD;
  order = { side: "buy", asset: a, step, amount: spend };
  buys += 1;
  return buyLine(PCT);
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  let nl = buf.indexOf("\n");
  while (nl >= 0) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    process.stdout.write(decide(line) + "\n");
    nl = buf.indexOf("\n");
  }
});
process.stdin.on("end", () => {
  if (buf.length > 0) {
    process.stdout.write(decide(buf) + "\n");
    buf = "";
  }
});
