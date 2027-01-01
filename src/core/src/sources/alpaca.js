import { latestSession, usClose } from '../market.js';
import { ask, blank, date, DAY, iso, list, YEAR } from './common.js';

const ALPACA = 'https://data.alpaca.markets/v2/stocks';

// The free plan has live trades from one exchange, IEX, and those of all exchanges once they are 15 minutes old.
const ALPACA_DELAY = 16 * 60_000;

/** The key is the key id and the secret key with a colon between them. */
function alpacaKey(key) {
  const at = key.indexOf(':');
  return { headers: { 'APCA-API-KEY-ID': key.slice(0, at), 'APCA-API-SECRET-KEY': key.slice(at + 1) }, badKey: 403 };
}

const alpacaBars = (symbols, step, from, to) =>
  `${ALPACA}/bars?symbols=${list(symbols)}&timeframe=${step}&start=${iso(from)}&end=${iso(to)}&feed=sip&adjustment=split&limit=10000`;

// A day's bar is stamped with midnight in New York, which is the same date in UTC.
const alpacaDays = (bars = []) =>
  bars.map(({ t, o, h, l, c, v }) => ({ date: t.slice(0, 10), open: o, high: h, low: l, close: c, volume: v }));

/** Same rules as `quote` in the Rust engine's alpaca.rs. */
function alpacaQuote(latest, days, now) {
  const [open, close] = latestSession('us_equity', now);
  const today = date(open);
  const before = (day) => days.filter((d) => d.date < day).pop();
  let bar = days.find((d) => d.date === today);
  // Nanoseconds are more than Qt can read.
  const at = latest ? Date.parse(`${latest.t.slice(0, 19)}Z`) : 0;
  const live = at >= open && at <= close && now < close + ALPACA_DELAY && (!bar || at >= now - ALPACA_DELAY);
  let asOf = at;
  if (!live) {
    asOf = Math.min(close, now - ALPACA_DELAY);
    if (!bar) {
      bar = before(today);
      if (!bar) return null;
      asOf = usClose(bar.date);
    }
  }
  const price = live ? latest.p : bar.close;
  return {
    ...blank,
    price,
    currency: 'USD',
    base: before(bar?.date ?? today)?.close ?? null,
    open: bar?.open ?? null,
    high: bar ? Math.max(bar.high, price) : null,
    low: bar ? Math.min(bar.low, price) : null,
    volume: bar?.volume ?? null,
    source: 'alpaca',
    as_of: asOf ? iso(asOf) : null,
    fetched_at: iso(now),
  };
}

export const alpaca = {
  name: 'Alpaca',
  segments: ['us_equity'],
  idKey: 'alpaca',
  needsKey: true,
  pollEvery: 60_000,
  batch: 100,
  async read(members, { key, get, now }) {
    const symbols = members.map((m) => m.ids.alpaca);
    const from = now - ALPACA_DELAY - 12 * DAY;
    const [live, bars] = await Promise.all([
      ask(get, `${ALPACA}/trades/latest?symbols=${list(symbols)}&feed=iex`, alpacaKey(key)),
      ask(get, alpacaBars(symbols, '1Day', from, now - ALPACA_DELAY), alpacaKey(key)),
    ]);
    const quotes = {};
    symbols.forEach((id) => {
      quotes[id] = alpacaQuote(live.trades?.[id], alpacaDays(bars.bars?.[id]), now);
    });
    return quotes;
  },
};

export async function alpacaHistory(id, key, get, now) {
  const body = await ask(get, alpacaBars([id], '1Day', now - ALPACA_DELAY - YEAR * DAY, now - ALPACA_DELAY), alpacaKey(key));
  return alpacaDays(body.bars?.[id]);
}

export async function alpacaToday(id, key, get, now) {
  const [open, close] = latestSession('us_equity', now);
  const end = Math.min(close, now - ALPACA_DELAY);
  if (end <= open) return [];
  const { bars } = await ask(get, alpacaBars([id], '1Min', open, end), alpacaKey(key));
  return (bars?.[id] ?? []).map(({ t, c }) => ({ time: Date.parse(t), close: c }));
}
