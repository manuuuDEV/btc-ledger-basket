# BTC Ledger basket bot

A deterministic entry for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![BTC Ledger bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Leaderboard rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Prize reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/manuuuDEV/btc-ledger-basket/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty page: <https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4>

## What it does

The bot holds a fixed basket of the three tradeable names against BTC (ETH 50%, SOL 25%, RAY 25% of
total holdings), buys it once on the third step of the replay, and then holds until the portfolio
itself draws down 350 basis points from its own high-water mark. At that point it sells the whole
basket and never re-enters.

The objective is `score = final BTC × (1 − worst drawdown)`. The fee (0.3% per trade) is paid once
on entry and once on exit, so trading often is a direct loss; capping the drawdown is the only lever
that multiplies through. That is why the rule is "enter early, hold, exit on a portfolio stop" and not
a signal-chasing strategy: on a three-day window, any short-horizon signal fit to the dev data is
noise, while an uncapped drawdown halves the score.

Full reasoning, the parameter choice, and the out-of-sample measurements are in
[STRATEGY.md](STRATEGY.md).

## Protocol

`main.ts` speaks the kit's lockstep protocol on stdin/stdout: one JSON candle line in, exactly one
JSON decision line out, flushed per line.

```
{"asset":"ETH","t":1764548100000,"open":"31250000000","high":"...","low":"...","close":"...","volume":"0"}
{"action":"hold"}
```

* Line in, line out. Nothing is written after the last input line; EOF exits cleanly.
* Balances are exact `BigInt` pBTC (10⁻¹² BTC) and quantities exact `BigInt` of 10⁻¹² units. Every
  comparison is an integer product — no floating point anywhere in the accounting.
* No randomness, no clock reads, no environment lookups, no file or network I/O. Two runs of the same
  input produce byte-identical output.
* A line that is not the expected asset or not a plain integer price string is answered with `hold`.
  A missing candle for an asset or a step is simply a step the bot does not see, which is safe
  because the rule depends on the portfolio mark, not on candlestick continuity.

## Run it

Node 22 or later (the harness runs the file with type stripping, so no build step is needed):

```sh
node main.ts < candles.ndjson
```

Local grading against the official dev window:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

Measured on the official dev window: **score 1.0655**, final 1.0864 BTC, worst drawdown **1.92%**,
3 trades (entry), 0 rejections.

## License

MIT — see [LICENSE](LICENSE).
