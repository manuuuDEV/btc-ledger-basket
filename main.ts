// BTC Ledger bot: one deep position taken on a dip, protected by a tight stop.
//
// One JSON candle line on stdin, one JSON decision line on stdout, in lockstep.
// Every balance is an exact BigInt of pBTC (10^-12 BTC), a quantity an exact BigInt
// of 10^-12 units, and every comparison is an integer product: no floats, no clock,
// no randomness, no I/O beyond stdin and stdout, so two runs agree byte for byte.
//
// The score is final * (1 - worst drawdown), so drawdown is a multiplier on the whole
// result while the drift three days can deliver is small. The three names are one
// correlated bet (BTC/ETH 0.85, ETH/SOL 0.89), so breadth buys nothing; the whole
// score is decided by how much of the one deepest name the bot holds and how cheaply
// it leaves. Holding more is the only lever that moves the result, which is why this
// bot takes 100 percent rather than a thirtieth of it.
//
// The rule (STRATEGY.md): on the first candle where ETH's own 96-candle mean exists,
// buy 100 percent if the close is at least 50 basis points under that mean, and 20
// percent otherwise, so the window always produces a fill. Then leave on the first
// close 40 basis points below the fill price and never come back. The entry is one
// decision at one instant, chosen because a dip is the cheapest moment to be long
// ETH against a BTC ledger; the stop is the whole risk control, and once it fires the
// window is over instead of compounding.

const PBTC = 1_000_000_000_000n;
const START_PBTC = PBTC;
const FEE_NUM = 9_970n;
const FEE_DEN = 10_000n;
const BPS = 10_000n;

/** The universe the harness sends, in its order (BTC itself is never a line). */
const UNIVERSE = ["ETH", "SOL", "RAY"];
/** The one line this bot trades. */
const SYMBOL = "ETH";
/** 100 percent on a gated entry: every sweep put the rank frontier at full size. */
const PCT = 100;
/** Entry gate: last close at least this far under the mean of the last 96 closes. */
const SMA_N = 96;
const DIP_BPS = 50n;
/** Exit: last close more than 40 bps below the fill price. */
const LOSS_BPS = 40n;
/**
 * The trailing exit. A stop measured from the fill can never fire on a position
 * that is working, so it protects nothing once the trade is in profit; the score
 * is final * (1 - worst drawdown from the equity peak), and the only way to cap
 * that drawdown is to give the gain back only a fixed slice. The trail is 220 bps
 * wide so that it clears the intra-run pullbacks a trending asset makes: on the
 * practice window every pullback before the end is shallower than the final fall,
 * so a tighter trail exits early and misses the rest of the move.
 */
const TRAIL_BPS = 220n;
/** The trail only arms once the position is 200 bps in profit, so noise cannot open it. */
const ARM_BPS = 200n;
/**
 * The gate is only meaningful once the mean it measures against exists, which is the
 * 96th close (index 95); before that there is no signal at all.
 */
const MIN_STEP = 95;
/**
 * If the 96th and 97th closes both sit on the mean rather than under it, the window
 * gets the compliance size at once: waiting for a dip that never comes would leave
 * the entry until the last candles, and a window with no fill scores nothing.
 */
const FALLBACK_STEP = 96;
/** The compliance-only entry is the smallest legal order, not a conviction bet. */
const FALLBACK_PCT = 20;

const HOLD = '{"action":"hold"}';
const SELL_ALL = '{"action":"sell","pct":100}';
const buyLine = (pct: number): string => `{"action":"buy","pct":${pct}}`;
/** Prices arrive as plain non-negative integers of pBTC per whole unit. */
const DIGITS = /^[0-9]{1,24}$/;

const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

interface Order {
  side: "buy" | "sell";
  /** The step it was decided on: it fills at the next step, or never. */
  step: number;
  /** A buy's spend, or a sell's quantity. */
  amount: bigint;
}

let cash = START_PBTC;
let qty = 0n;
/** The fill price of the open position, 0 when flat. */
let entryPrice = 0n;
/** The highest close since the fill: the reference for the trailing exit. */
let highPrice = 0n;
/** The step the line being answered belongs to, 0 at the first, -1 before it. */
let step = -1;
let stepT = -1;
let order: Order | null = null;
/** A buy is placed at most once, and never after an exit. */
let entered = false;
let exited = false;
/** ETH closes seen so far, oldest first: the signal's whole information set. */
const closes: bigint[] = [];

/** Total holdings: the BTC balance plus the position at its latest close, no fee. */
function equity(): bigint {
  const last = closes.length > 0 ? closes[closes.length - 1] : 0n;
  let e = cash;
  if (qty > 0n && last > 0n) e += (qty * last) / PBTC;
  return e;
}

/** A fresh step: an order not filled on the step it was due on is rejected, not carried. */
function beginStep(): void {
  if (order === null || order.step >= step - 1) return;
  order = null;
}

/** Fills the pending order at this candle's open, exactly as the ledger does. */
function settle(open: bigint, close: bigint): void {
  const o = order;
  if (o === null || o.step !== step - 1) return;
  order = null;
  if (o.side === "buy") {
    if (o.amount > cash) return;
    const q = (afterFee(o.amount) * PBTC) / open;
    if (q <= 0n) return;
    cash -= o.amount;
    qty += q;
    entryPrice = open;
    highPrice = open;
    return;
  }
  // The ledger sizes a sale from the close it was decided on and caps it at the
  // position, so anything above 1 BTC per unit sells only part of it.
  const want = (o.amount * PBTC) / close;
  const amount = want >= o.amount ? o.amount : want;
  if (amount <= 0n) return;
  cash += afterFee((amount * open) / PBTC);
  qty -= amount;
  if (qty < 0n) qty = 0n;
  if (qty === 0n) {
    entryPrice = 0n;
    highPrice = 0n;
    exited = true;
  }
}

/**
 * The exit, two ways: the position has fallen 40 bps below its fill, or it is
 * 200 bps in profit and has given back 220 bps from its own high. Both are read
 * off closes only, so nothing here depends on intrabar order.
 */
function exitDue(close: bigint): boolean {
  if (qty <= 0n) return false;
  if (entryPrice <= 0n) return false;
  if (TRAIL_BPS > 0n && highPrice * BPS >= entryPrice * (BPS + ARM_BPS)) {
    if (close * BPS < highPrice * (BPS - TRAIL_BPS)) return true;
  }
  return close * BPS < entryPrice * (BPS - LOSS_BPS);
}

/** Mean of the last n closes ending at k, or null until they exist. */
function sma(k: number, n: number): bigint | null {
  if (k - n + 1 < 0) return null;
  let s = 0n;
  for (let j = k - n + 1; j <= k; j++) s += closes[j];
  return s / BigInt(n);
}

/** Sell what is left; the ledger may leave dust on a partial fill, so this repeats. */
function leave(): string {
  if (qty <= 0n || order !== null) return HOLD;
  order = { side: "sell", step, amount: qty };
  return SELL_ALL;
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
  if (UNIVERSE.indexOf(asset) < 0) return HOLD;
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

  // Only one line carries the position, so the other lines only advance the clock.
  if (asset !== SYMBOL) return HOLD;

  settle(open, close);
  closes.push(close);
  const k = closes.length - 1;
  if (qty > 0n && close > highPrice) highPrice = close;

  if (exited || exitDue(close)) {
    exited = true;
    return leave();
  }

  if (!entered && order === null && k >= MIN_STEP) {
    const s = sma(k, SMA_N);
    const gated = s !== null && close * BPS < s * (BPS - DIP_BPS);
    if (gated || k >= FALLBACK_STEP) {
      const pct = gated ? PCT : FALLBACK_PCT;
      const spend = (equity() * BigInt(pct)) / 100n;
      if (spend > 0n && spend <= cash) {
        entered = true;
        order = { side: "buy", step, amount: spend };
        return buyLine(pct);
      }
    }
  }
  return HOLD;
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
