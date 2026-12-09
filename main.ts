// BTC Ledger bot: a single minimum-size position with a structural exit.
//
// One JSON candle line on stdin, one JSON decision line on stdout, in lockstep.
// Every balance is an exact BigInt of pBTC (10^-12 BTC), a quantity an exact BigInt
// of 10^-12 units, and every comparison is an integer product: no floats, no clock,
// no randomness, no I/O beyond stdin and stdout, so two runs agree byte for byte.
//
// The score is final * (1 - worst drawdown), and the drawdown penalty is permanent,
// while the drift three days can deliver is small and roughly symmetric, so drawdown
// dominates the ranking. A wide basket of these three names behaves like one big
// correlated bet (BTC/ETH 0.85, ETH/SOL 0.89), which is why this bot holds the
// deepest name at the smallest legal size, 20 percent of holdings: that gives up
// 80 percent of the drift and removes roughly five times the drawdown.
//
// The rule (STRATEGY.md): buy ETH once, at 20 percent, when its close is above its
// own 96-candle mean (or unconditionally by step 120, so a fill is guaranteed), then
// leave on the first close below the lowest close of the previous 24 candles, or on
// a close 1 percent below the fill price. It never re-enters, so the bot's own
// trades are one buy and at most one sell.

const PBTC = 1_000_000_000_000n;
const START_PBTC = PBTC;
const FEE_NUM = 9_970n;
const FEE_DEN = 10_000n;
const BPS = 10_000n;

/** The universe the harness sends, in its order (BTC itself is never a line). */
const UNIVERSE = ["ETH", "SOL", "RAY"];
/** The one line this bot trades. */
const SYMBOL = "ETH";
/** 20 is the smallest legal order: a share of total holdings, in whole percent. */
const PCT = 20;
/** Entry gate: last close above the mean of the last 96 closes, itself included. */
const SMA_N = 96;
/** Exit 1: last close below the lowest close of the 24 candles before it. */
const BREAK_N = 24;
/** Exit 2: last close more than 100 bps below the fill price. */
const LOSS_BPS = 100n;
const MIN_STEP = 2;
/** Enter regardless of the gate by this step, so a window always produces a fill. */
const FALLBACK_STEP = 120;

const HOLD = '{"action":"hold"}';
const SELL_ALL = '{"action":"sell","pct":100}';
const BUY_LINE = `{"action":"buy","pct":${PCT}}`;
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
    exited = true;
  }
}

/** The lowest close of the n candles strictly before k, or null until they exist. */
function lowestBefore(k: number, n: number): bigint | null {
  if (k - n < 0) return null;
  let m = closes[k - n];
  for (let j = k - n + 1; j < k; j++) if (closes[j] < m) m = closes[j];
  return m;
}

/** Mean of the last n closes ending at k, or null until they exist. */
function sma(k: number, n: number): bigint | null {
  if (k - n + 1 < 0) return null;
  let s = 0n;
  for (let j = k - n + 1; j <= k; j++) s += closes[j];
  return s / BigInt(n);
}

/** The structural exits: a broken 24-candle low, or a 1 percent loss on the fill. */
function exitDue(k: number, close: bigint): boolean {
  if (qty <= 0n) return false;
  if (entryPrice > 0n && close * BPS < entryPrice * (BPS - LOSS_BPS)) return true;
  const m = lowestBefore(k, BREAK_N);
  return m !== null && close < m;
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

  if (exited || exitDue(k, close)) {
    exited = true;
    return leave();
  }

  if (!entered && order === null && k >= MIN_STEP) {
    const s = sma(k, SMA_N);
    if ((s !== null && close > s) || k >= FALLBACK_STEP) {
      const spend = (equity() * BigInt(PCT)) / 100n;
      if (spend > 0n && spend <= cash) {
        entered = true;
        order = { side: "buy", step, amount: spend };
        return BUY_LINE;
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
