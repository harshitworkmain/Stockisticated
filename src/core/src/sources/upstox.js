import { indiaClose, isSettled, missesLastSession, upstoxDay } from '../market.js';
import { ask, blank, date, DAY, HOUR, iso, json, list, positive, YEAR } from './common.js';

const EXCHANGE = /^[NB]SE_(EQ|INDEX|FO)\|/;
const INDIA = ['nse_equity', 'nse_index', 'nse_derivative', 'bse_equity', 'bse_index', 'bse_derivative', 'bond', 'commodity'];

// A foreign market's holiday comes as a day that only repeats the last close.
const isHoliday = (id, { open, high, low, close }, before) =>
  id.startsWith('GLOBAL_') && [open, high, low, close].every((price) => price === before);

const upstoxUrl = (id, before, after) =>
  `https://api.upstox.com/v3/historical-candle/${before}${encodeURIComponent(id)}${after}`;

function upstoxDaysUrl(id, now, days) {
  const local = now + 330 * 60_000;
  return upstoxUrl(id, '', `/days/1/${date(local)}/${date(local - days * DAY)}`);
}

function upstoxCandles(body, id) {
  return body.data.candles
    .map(([time, open, high, low, close, volume]) => ({ date: time.slice(0, 10), open, high, low, close, volume }))
    .reverse()
    .filter((day, i, days) => !isHoliday(id, day, days[i - 1]?.close));
}

function upstoxMinutes(body) {
  return body.data.candles
    .map(([time, open, high, low, close, volume]) => ({ time: Date.parse(time), open, high, low, close, volume }))
    .reverse();
}

const recentDays = new Map();

async function upstoxDays(id, get, now) {
  const known = recentDays.get(id);
  if (known && now >= known.at && now < known.until) return known.days;
  let days = upstoxCandles(await ask(get, upstoxDaysUrl(id, now, 21), json), id);
  let keep = HOUR;
  if (EXCHANGE.test(id) && missesLastSession(days, now)) {
    // Upstox's network can repeat a reply from before the last session was added, for most
    // of a day. Another range is a new question, so its length changes each hour.
    const hour = Math.floor(((now + 5.5 * HOUR) % DAY) / HOUR);
    days = upstoxCandles(await ask(get, upstoxDaysUrl(id, now, 22 + hour), json), id);
    if (missesLastSession(days, now)) keep = HOUR / 6;
  }
  recentDays.set(id, { at: now, until: now + keep, days });
  return days;
}

const lastQuotes = new Map();

/** Keeps the known quote when a reply is from an earlier day. */
function neverBack(id, quote) {
  const known = lastQuotes.get(id);
  const day = (q) => (q.as_of ? upstoxDay(Date.parse(q.as_of)) : '');
  if (quote && known && known.fetched_at <= quote.fetched_at && day(quote) < day(known)) {
    return { ...known, fetched_at: quote.fetched_at };
  }
  if (quote) lastQuotes.set(id, quote);
  return quote;
}

/** Same rules as `quote` in src/engine/src/sources/upstox_open.rs. */
function upstoxQuote(instrument, days, minutes, now) {
  const exchange = EXCHANGE.test(instrument.ids.upstox);
  const world = instrument.ids.upstox.startsWith('GLOBAL_');
  const currency = { world_index: null, world_commodity: 'USD' }[instrument.segment];
  const about = { ...blank, currency: currency === undefined ? 'INR' : currency, source: 'upstox_open', fetched_at: iso(now) };
  const last = days[days.length - 1];
  const still = last && minutes.every((m) => isHoliday(instrument.ids.upstox, m, last.close));
  const latest = still ? undefined : minutes[minutes.length - 1];

  if (latest && !(last && last.date > upstoxDay(latest.time))) {
    const day = upstoxDay(latest.time);
    const today = minutes.filter((m) => upstoxDay(m.time) === day);
    const before = days.filter((d) => d.date < day);
    // Just after midnight in India the reply holds only the end of a foreign session.
    const whole = (today[0].time + 5.5 * HOUR) % DAY >= 3 * HOUR;
    // Upstox repeats the last price for minutes without a trade.
    const traded = today.filter((m) => m.volume > 0).pop() ?? latest;
    const end = Math.min(traded.time + 60_000, now);
    return {
      ...about,
      price: latest.close,
      base: before[before.length - 1]?.close ?? null,
      open: whole ? today[0].open : null,
      high: whole ? Math.max(...today.map((m) => m.high)) : null,
      low: whole ? Math.min(...today.map((m) => m.low)) : null,
      volume: world ? null : today.reduce((sum, m) => sum + m.volume, 0),
      as_of: iso(exchange ? Math.min(end, indiaClose(day)) : end),
    };
  }
  if (!last) return null;
  return {
    ...about,
    price: last.close,
    base: days[days.length - 2]?.close ?? null,
    open: last.open,
    high: last.high,
    low: last.low,
    volume: world ? null : last.volume,
    as_of: iso(exchange ? Math.min(indiaClose(last.date), now) : Date.parse(last.date)),
    daily: !exchange,
  };
}

export const upstox = {
  name: 'Upstox',
  segments: INDIA,
  idKey: 'upstox',
  needsKey: true,
  pollEvery: 30_000,
  batch: 200,
  async read(members, { key, get, now }) {
    const ids = members.map((m) => m.ids.upstox);
    const body = await ask(get, `https://api.upstox.com/v3/market-quote/quotes?instrument_key=${list(ids)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
    });
    const quotes = {};
    for (const item of Object.values(body.data)) {
      if (!positive(item.last_price)) continue;
      const traded = Number(item.last_trade_time);
      quotes[item.instrument_token] = {
        ...blank,
        price: item.last_price,
        currency: 'INR',
        base: positive(item.prev_close_price),
        open: positive(item.ohlc?.open),
        high: positive(item.ohlc?.high),
        low: positive(item.ohlc?.low),
        volume: item.volume ?? null,
        source: 'upstox',
        as_of: traded > 0 ? iso(traded) : null,
        fetched_at: iso(now),
      };
    }
    // Upstox leaves the previous close of an index empty.
    await Promise.all(Object.entries(quotes).filter(([, quote]) => !quote.base).map(async ([id, quote]) => {
      const days = await upstoxDays(id, get, now).catch(() => []);
      const today = upstoxDay(Date.parse(quote.as_of ?? quote.fetched_at));
      quote.base = days.filter((d) => d.date < today).pop()?.close ?? null;
    }));
    return quotes;
  },
};

export const upstoxOpen = {
  name: 'Upstox public prices',
  segments: [...INDIA, 'world_index', 'world_commodity', 'currency'],
  idKey: 'upstox',
  needsKey: false,
  pollEvery: 60_000,
  batch: 1,
  async read(members, { get, now }) {
    const instrument = members[0];
    const id = instrument.ids.upstox;
    const days = await upstoxDays(id, get, now);
    const settled = days.length > 0 && EXCHANGE.test(id) && isSettled('nse_equity', days[days.length - 1].date, now);
    const minutes = settled ? [] : upstoxMinutes(await ask(get, upstoxUrl(id, 'intraday/', '/minutes/1'), json));
    return { [id]: neverBack(id, upstoxQuote(instrument, days, minutes, now)) };
  },
};

export const upstoxHistory = async (id, get, now) => upstoxCandles(await ask(get, upstoxDaysUrl(id, now, YEAR), json), id);

export async function upstoxToday(id, get) {
  const minutes = upstoxMinutes(await ask(get, upstoxUrl(id, 'intraday/', '/minutes/1'), json));
  const last = minutes[minutes.length - 1];
  return minutes.filter((m) => upstoxDay(m.time) === upstoxDay(last.time)).map(({ time, close }) => ({ time, close }));
}
