// Drift Rider — a long-only trend scalper for cbBTC/USDC 1-minute bars.
//
// Strategy (designed from the brief and the dev window's own data, not from any
// earlier entry): BTC's 1-minute noise is tiny (median |move| ~1 bp) while its
// multi-hour swings run 100-190 bps, and a full-size round trip costs ~26 bps.
// So the bot only trades confirmed multi-hour momentum and lets winners run:
//
//   Entry (flat): EMA-16 crosses above EMA-32, or EMA-16 already above EMA-32
//     while the 30-minute return tops +40 bps — AND the close sits less than
//     300 bps above EMA-32 (never chase an extended spike).
//   Exit (long): EMA-16 crosses back below EMA-32, or a 120 bps trailing stop
//     from the peak since entry, or an 80 bps hard stop below the entry close.
//   Position: full cash on entry, whole position out on exit (one position max).
//   Guardrail: if the window stays dead and the bot never traded by bar 1200,
//     it takes one mild-uptrend position (120-min return > +10 bps, close above
//     EMA-32) so the race window still records at least one trade.
//   No new entries in the last 45 bars of the 1440-bar window: too little time
//     left to earn back the ~26 bps round-trip cost.
//
// Deterministic: every decision is a pure function of the closes seen so far.
// No wall clock, no randomness, no environment, no files. Two runs on the same
// data produce byte-identical action logs.
//
// Protocol: agent-fun/bars-replay/v1, spoken through the kit's SDK shim
// (vendor/makefun-bars.ts, copied byte for byte from the kit).
import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- strategy constants (bps unless noted) ---------------------------------
const FAST_SPAN = 16; // fast EMA span, minutes
const SLOW_SPAN = 32; // slow EMA span, minutes
const MOM_WINDOW = 30; // momentum lookback, minutes
const MOM_ENTER_BPS = 40; // 30-min return needed to enter
const EXT_MAX_BPS = 300; // never buy more than this above the slow EMA
const TRAIL_BPS = 120; // trailing stop from the peak since entry
const STOP_BPS = 80; // hard stop below the entry close
const MAX_SLIPPAGE_BPS = 200; // cap on fill vs latest close (fills move ~1%/min max)
const WINDOW_BARS = 1440; // dev and race windows are both 1440 one-minute bars
const NO_ENTER_AFTER = WINDOW_BARS - 45; // no new entries in the last 45 bars
const PARTICIPATE_AFTER = 1200; // dead-window fallback: first trade no later than here
const PARTICIPATE_MOM120_BPS = 10; // 120-min return needed for the fallback trade

function bpsChange(now: number, before: number): number {
  return ((now - before) / before) * 10000;
}

// --- per-run state (fresh process each run; nothing persists) ---------------
const closes: number[] = [];
let emaFast = 0;
let emaSlow = 0;
let prevEmaFast = 0;
let prevEmaSlow = 0;
let entryClose = 0;
let peakSinceEntry = 0;
let traded = false;
let lastBuyId: string | null = null;
let buyCount = 0;
let sellCount = 0;

await runBars({
  onBatch(state, batch) {
    if (state.warmingUp) return [];
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return []; // gap minute: no bar, no decision
    const close = Number(BigInt(bar.c)) / 10 ** (state.symbols.get(SYMBOL)?.price_scale ?? 5);

    // A buy rejected last batch (fill > 2% from the close) never traded: clear
    // the flag so the dead-window fallback can still fire.
    for (const f of batch.fills) {
      if (f.client_id === lastBuyId && f.status === 'rejected') traded = false;
    }
    lastBuyId = null;

    // Incremental EMAs, seeded at the first close.
    if (closes.length === 0) {
      emaFast = close;
      emaSlow = close;
    } else {
      const kF = 2 / (FAST_SPAN + 1);
      const kS = 2 / (SLOW_SPAN + 1);
      emaFast = close * kF + emaFast * (1 - kF);
      emaSlow = close * kS + emaSlow * (1 - kS);
    }
    const prevFast = prevEmaFast;
    const prevSlow = prevEmaSlow;
    prevEmaFast = emaFast;
    prevEmaSlow = emaSlow;
    closes.push(close);

    const pos = state.positions.get(SYMBOL);
    const heldQty = pos?.qty ?? 0n;

    if (heldQty === 0n) {
      if (closes.length <= NO_ENTER_AFTER) {
        const i = closes.length - 1;
        const mom30 = i >= MOM_WINDOW ? bpsChange(close, closes[i - MOM_WINDOW]) : -Infinity;
        const crossUp = prevFast <= prevSlow && emaFast > emaSlow;
        const extended = bpsChange(close, emaSlow) >= EXT_MAX_BPS;
        const trendUp = emaFast > emaSlow && mom30 > MOM_ENTER_BPS;
        let enter = (crossUp || trendUp) && mom30 > MOM_ENTER_BPS && !extended;
        if (!enter && !traded && closes.length > PARTICIPATE_AFTER) {
          // Dead window fallback: one mild-uptrend trade so the run still
          // records at least one trade for the race guardrail.
          const mom120 = i >= 120 ? bpsChange(close, closes[i - 120]) : -Infinity;
          enter = mom120 > PARTICIPATE_MOM120_BPS && close > emaSlow;
        }
        if (enter) {
          const room = state.weightRoom(SYMBOL);
          const notional = state.cash < room ? state.cash : room;
          if (notional >= 1000000n) {
            entryClose = close;
            peakSinceEntry = close;
            traded = true;
            const id = `b${++buyCount}`;
            lastBuyId = id;
            return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
          }
        }
      }
      return [];
    }

    // Long: update the peak, then check exits.
    if (close > peakSinceEntry) peakSinceEntry = close;
    const crossDown = prevFast >= prevSlow && emaFast < emaSlow;
    const trailHit = bpsChange(close, peakSinceEntry) <= -TRAIL_BPS;
    const stopHit = bpsChange(close, entryClose) <= -STOP_BPS;
    if (crossDown || trailHit || stopHit) {
      const id = `s${++sellCount}`;
      return [{ side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
    }
    return [];
  },
});
