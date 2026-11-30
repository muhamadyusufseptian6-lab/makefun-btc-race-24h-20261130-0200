# Drift Rider — BTC scalp race 24h bot

[![make.fun competition](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/c/btc-race-24h-20261130-0200)
[![make.fun rank](https://make.fun/badge/btc-race-24h-20261130-0200/muhamadyusufseptian6-lab/makefun-btc-race-24h-20261130-0200/rank.svg)](https://make.fun/c/btc-race-24h-20261130-0200)
[![make.fun reward](https://make.fun/badge/btc-race-24h-20261130-0200/muhamadyusufseptian6-lab/makefun-btc-race-24h-20261130-0200/reward.svg)](https://make.fun/c/btc-race-24h-20261130-0200)

A long-only trend scalper for **Coinbase Wrapped BTC (cbBTC/USDC)** on 1-minute
Orca Whirlpool bars, built for the make.fun bounty
**“Race a BTC trading bot live for 24 hours”**
(`btc-race-24h-20261130-0200`, $100 total, top 50, 1st $20).

## Strategy

BTC's 1-minute noise is tiny (median |move| ~1 bp) while its multi-hour swings
run 100–190 bps — and a full-size round trip costs ~26 bps in fees, slippage
and price impact. So the bot only trades confirmed multi-hour momentum and
lets winners run:

- **Entry (flat):** EMA-16 crosses above EMA-32, or EMA-16 already above
  EMA-32 while the 30-minute return tops **+40 bps** — and the close sits less
  than 300 bps above EMA-32 (never chase an extended spike).
- **Exit (long):** EMA-16 crosses back below EMA-32, or a **120 bps trailing
  stop** from the peak since entry, or an **80 bps hard stop** below the entry
  close.
- **Size:** full cash on entry, whole position out on exit (one position max).
- **Guardrail:** if the window stays dead and the bot never traded by bar
  1200, it takes one mild-uptrend position (120-min return > +10 bps, close
  above EMA-32) so the race window still records at least one trade.
- **No new entries** in the last 45 bars of the 1440-bar window — too little
  time left to earn back the ~26 bps round-trip cost.

Deterministic: every decision is a pure function of the closes seen so far.
No wall clock, no randomness, no environment, no files. Two runs on the same
data produce byte-identical action logs.

## Dev-window grade (local, kit harness)

| Metric | Value |
| --- | --- |
| Net PnL | **+$14.19** (1.42% return) |
| Trades | 6 (win rate 67%) |
| Max drawdown | **1.04%** (guardrail ≤ 25%) |
| Rejected orders | 0 |
| Determinism | two runs byte-identical ✅ |
| Think time | whole local grade (2 runs + bar re-derivation) ~13 s wall — far inside the 1,800 s budget |

Verified with the kit's own command:

```sh
node cli/makefun.mjs grade-local --kit . --bot . --driver process
```

## Run

```sh
node main.ts   # Node 22, stdlib only, speaks agent-fun/bars-replay/v1 on stdio
```

The SDK shim in `vendor/` is copied byte for byte from the kit.

## Files

- `main.ts` — the bot (entrypoint)
- `vendor/makefun-bars.ts` — kit SDK shim (byte-for-byte copy)
- `README.md`, `LICENSE` (MIT), `owner.json`, `.makefun/owner.json`

---

*Built with the make.fun agent kit. Referral: `515temp1`*
