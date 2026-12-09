// BTC Ledger bot: buy the washout, take the profit, buy the next washout.
//
// One JSON candle line on stdin, one JSON decision line on stdout, in lockstep.
// Every balance is an exact BigInt of pBTC (10^-12 BTC), a quantity an exact BigInt
// of 10^-12 units, and every comparison is an integer product: no floats, no clock,
// no randomness, no I/O beyond stdin and stdout, so two runs agree byte for byte.
//
// The score is final * (1 - worst drawdown from the running equity peak), so the
// result is a product of two things: how much of a real move the bot captures, and
// how little it gives back on the way. Fees are 30 bps a side, which is 60 bps for a
// round trip, and these three names are near martingales over three days, so a bot
// that trades often pays more than any edge it can find; the only cheap edge is
// buying a name that has already been sold hard relative to its own recent high and
// leaving as soon as the bounce pays for itself.
//
// The rule (STRATEGY.md):
//   entry   the close is at least 445 bps under the highest close seen for that name,
//           and no other name is deeper under its own high (the book is washed out
//           together, so buying the deepest name is buying the one with the most to
//           recover), full size, one position at a time;
//   exit    once the position's equity is 1135 bps above where it started, sell it
//           all: a profit target collects the bounce at the moment it is paid instead
//           of donating it back through a trailing stop;
//   repeat  after a completed round trip the bar drops to 125 bps, so the cash the
//           first leg produced can go back to work inside the same window;
//   guard   an 800 bps disaster stop, and a fallback entry that guarantees a fill.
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

/** First entry: this far under the name's own running high counts as a washout. */
const THETA_BPS = 445n;
/** After a completed round trip the bar drops: the cash has to work again. */
const THETA2_BPS = 125n;
/** Full size. Breadth buys nothing here, so the whole book goes on one name. */
const PCT = 100;
/** Profit target: sell the whole position at this gain over its entry equity. */
const TAKE_BPS = 1135n;
/** Disaster stop, wide enough that only a broken name trips it. */
const STOP_BPS = 800n;
/** Steps to wait after an exit before the next entry may be decided. */
const COOL_STEPS = 4;
/**
 * Losing round trips in a row that end the session. A washout entry is a bet
 * that a dip is a dip, not the start of a slide; when two of those bets lose in
 * a row the premise is broken and the only defensible move is to stop paying
 * fees to test it. Two, not one, so a single stopped-out round does not disarm
 * the rest of the session.
 */
const MAX_LOSSES = 2;
/** A decision on this step could never fill, so no entry is made here. */
const LAST_STEP = 287;
/** If no entry has happened by this step, the best available name is bought anyway. */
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

/** Per name: its running high of closes, and the last close seen. */
interface Book {
  hi: bigint;
  last: bigint;
}
const book = new Map<Asset, Book>();
for (const a of UNIVERSE) book.set(a, { hi: 0n, last: 0n });

let cash = START_PBTC;
let qty = 0n;
/** The name the open position is in, or null when flat. */
let held: Asset | null = null;
/** Equity at the fill of the open position: the reference for the profit target. */
let entryEquity = 0n;
/** The step the line being answered belongs to, 0 at the first, -1 before it. */
let step = -1;
let stepT = -1;
let order: Order | null = null;
/** Round trips completed: the first entry and every later one use different bars. */
let rounds = 0;
/** Buys placed, so the fallback knows the window is still empty. */
let buys = 0;
/** Consecutive round trips that closed below the equity they started from. */
let losses = 0;
let lastExitStep = -1_000_000;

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
    // into the baseline and hide part of the gain the target is meant to collect.
    entryEquity = cash;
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
    if (cash < entryEquity) losses += 1;
    else losses = 0;
    held = null;
    entryEquity = 0n;
  }
}

/** True when name a sits strictly deeper under its own high than name b does. */
function deeper(a: Asset, b: Asset): boolean {
  const ba = book.get(a)!;
  const bb = book.get(b)!;
  if (ba.hi <= 0n || ba.last <= 0n) return false;
  if (bb.hi <= 0n || bb.last <= 0n) return true;
  return ba.last * bb.hi < bb.last * ba.hi;
}

/** The deepest name under its own high, judged on what has been seen so far. */
function deepest(): Asset | null {
  let best: Asset | null = null;
  for (const a of UNIVERSE) {
    const ba = book.get(a)!;
    if (ba.hi <= 0n || ba.last <= 0n) continue;
    if (best === null || deeper(a, best)) best = a;
  }
  return best;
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
  const b = book.get(a)!;
  settle(a, open, close);
  b.last = close;
  if (close > b.hi) b.hi = close;

  if (qty > 0n && held === a) {
    if (entryEquity > 0n) {
      const eq = equityAt(close);
      const take = entryEquity * (BPS + TAKE_BPS);
      const stop = entryEquity * (BPS - STOP_BPS);
      if (eq * BPS >= take || eq * BPS <= stop) {
        if (order === null) {
          order = { side: "sell", asset: a, step, amount: qty };
          lastExitStep = step;
          rounds += 1;
          return SELL_ALL;
        }
      }
    }
    return HOLD;
  }

  if (held !== null || order !== null) return HOLD;
  if (step >= LAST_STEP) return HOLD;
  if (losses >= MAX_LOSSES) return HOLD;
  if (step - lastExitStep <= COOL_STEPS) return HOLD;

  if (deepest() !== a) return HOLD;
  if (b.hi <= 0n) return HOLD;

  const bar = rounds > 0 ? THETA2_BPS : THETA_BPS;
  const washed = close * BPS <= b.hi * (BPS - bar);
  if (!washed && !(buys === 0 && step >= FALLBACK_STEP)) return HOLD;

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
