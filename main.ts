// BTC Ledger bot: a drawdown-capped basket of the quote-drift names.
//
// One JSON candle line on stdin, one JSON decision line on stdout, in lockstep.
// Every balance is an exact BigInt of pBTC (10^-12 BTC), a quantity an exact BigInt
// of 10^-12 units, and every comparison is an integer product: no floats, no clock,
// no randomness, no I/O beyond stdin and stdout, so two runs agree byte for byte.
//
// The rule (STRATEGY.md): buy a fixed basket once, early, then hold it until the
// portfolio itself falls TRAIL_BPS below its high-water mark, and sell all of it
// there. Nothing is ever re-entered, so the bot's own trades are the three entry
// buys plus at most three stop sells, and its worst drawdown is bounded by the
// trail plus the fee, which is what score = final * (1 - drawdown) rewards.

const PBTC = 1_000_000_000_000n;
const START_PBTC = PBTC;
const FEE_NUM = 9_970n;
const FEE_DEN = 10_000n;
const BPS = 10_000n;

/** The universe the harness sends, in its order (BTC itself is never a line). */
const UNIVERSE = ["ETH", "SOL", "RAY"];
/** The basket: ETH 50, SOL 25, RAY 25 of total holdings, each a legal 20 to 100. */
const WEIGHT = [50, 25, 25];
const ENTRY_STEP = 2;
const TRAIL_BPS = 350n;

const HOLD = '{"action":"hold"}';
const SELL_ALL = '{"action":"sell","pct":100}';
const BUY_LINES = WEIGHT.map((w) => `{"action":"buy","pct":${w}}`);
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

const qty = [0n, 0n, 0n];
const lastClose = [0n, 0n, 0n];
const orders: Array<Order | null> = [null, null, null];
const bought = [false, false, false];

let cash = START_PBTC;
/** The step the line being answered belongs to, 0 at the first, -1 before it. */
let step = -1;
let stepT = -1;
let committed = 0n;
let peak = 0n;
let baseline = false;
let stopped = false;

const held = (): boolean => qty[0] > 0n || qty[1] > 0n || qty[2] > 0n;
const pending = (): boolean => orders[0] !== null || orders[1] !== null || orders[2] !== null;

/** Total holdings: the BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = cash;
  for (let i = 0; i < 3; i++) if (qty[i] > 0n && lastClose[i] > 0n) e += (qty[i] * lastClose[i]) / PBTC;
  return e;
}

/** A fresh step: an order not filled on the step it was due on is rejected, not carried. */
function beginStep(): void {
  for (let i = 0; i < 3; i++) {
    const o = orders[i];
    if (o === null || o.step >= step - 1) continue;
    orders[i] = null;
    if (o.side === "buy") committed -= o.amount;
  }
}

/** Fills this asset's order at this candle's open, exactly as the ledger does. */
function settle(i: number, open: bigint, close: bigint): void {
  const o = orders[i];
  if (o === null || o.step !== step - 1) return;
  orders[i] = null;
  if (o.side === "buy") {
    committed -= o.amount;
    const q = (afterFee(o.amount) * PBTC) / open;
    if (q <= 0n || o.amount > cash) return;
    cash -= o.amount;
    qty[i] += q;
    return;
  }
  // The ledger sizes a sale from the close it was decided on and caps it at the
  // position, so anything above 1 BTC per unit sells only part of it.
  const want = (o.amount * PBTC) / close;
  const amount = want >= o.amount ? o.amount : want;
  if (amount <= 0n) return;
  cash += afterFee((amount * open) / PBTC);
  qty[i] -= amount;
  if (qty[i] < 0n) qty[i] = 0n;
}

/**
 * The stop sells every position on that position's own line, so the ledger sees one
 * sell per asset. Dust left by a partial fill is cleared the same way on the next line.
 */
function liquidate(i: number): string {
  if (qty[i] <= 0n || orders[i] !== null) return HOLD;
  orders[i] = { side: "sell", step, amount: qty[i] };
  return SELL_ALL;
}

/**
 * Marks the book at the latest closes. The high-water mark starts once every entry
 * order is resolved, so the entry fee itself is not mistaken for a drawdown.
 */
function mark(): bigint {
  const e = equity();
  if (!baseline) {
    if (pending() || !held()) return e;
    baseline = true;
    peak = e;
    return e;
  }
  if (e > peak) peak = e;
  return e;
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
  const i = UNIVERSE.indexOf(asset);
  if (i < 0) return HOLD;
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

  settle(i, open, close);
  lastClose[i] = close;
  const e = mark();

  // The stop: the whole basket leaves together, once, and is never re-entered.
  if (!stopped && held() && baseline && e * BPS < peak * (BPS - TRAIL_BPS)) stopped = true;
  if (stopped) return liquidate(i);

  // The entry: every weighted name buys once, on its own line of the entry step.
  if (step === ENTRY_STEP && !bought[i] && WEIGHT[i] > 0 && orders[i] === null) {
    const spend = (e * BigInt(WEIGHT[i])) / 100n;
    if (spend > 0n && spend <= cash - committed) {
      bought[i] = true;
      committed += spend;
      orders[i] = { side: "buy", step, amount: spend };
      return BUY_LINES[i];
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
