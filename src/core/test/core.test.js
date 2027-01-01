import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  changeOf, displayName, findMarkets, formatMove, formatPercent, formatPrice, freshness, GOLD, moveOver, pickSource, placeInYear, readEconomy,
  readHistory, readings, readQuotes, readSeries, searchCoins,
  signals, syncList, together, whenText,
} from '../src/index.js';

const sample = (name) => JSON.parse(readFileSync(new URL(`../../engine/tests/samples/${name}.json`, import.meta.url)));
const share = (id) => ({ segment: 'nse_equity', symbol: id, name: id, isin: null, ids: { upstox: id } });
const coin = { segment: 'crypto', symbol: 'BTC', name: 'Bitcoin', isin: null, ids: { coingecko: 'bitcoin' } };

const replies = {
  '/v3/market-quote/quotes': sample('upstox_quotes'),
  '/v1/gold': sample('metalcharts_gold'),
  '/api/v3/simple/price': sample('coingecko_prices'),
};
const get = async (url) => ({ status: 200, body: replies[new URL(url).pathname] });

test('reads the same samples as the engine', async () => {
  const sbin = share('NSE_EQ|INE062A01020');
  const readings = await readQuotes([sbin, share('NSE_EQ|gone'), coin, GOLD], { upstox: 'k', coingecko: 'k' }, get);
  const { quote } = readings['NSE_EQ|INE062A01020'];
  assert.deepEqual([quote.price, quote.base, quote.as_of], [810.5, 800, new Date(1798522200000).toISOString()]);
  assert.equal(readings['NSE_EQ|gone'].error, 'no_data');
  assert.ok(Math.abs(readings.bitcoin.quote.base - 4_000_000) < 0.01);
  assert.equal(readings.XAU.quote.price, 3547.48306);
});

test('asks again when the last session is missing after midnight', async () => {
  const asked = [];
  const after = async (url) => {
    asked.push(url);
    const days = [['2026-12-30T00:00:00+05:30', 100, 100, 100, 100, 10, 0]];
    if (url.endsWith('/2026-12-10')) days.unshift(['2026-12-31T00:00:00+05:30', 110, 110, 110, 110, 10, 0]);
    return { status: 200, body: { data: { candles: url.includes('/intraday/') ? [] : days } } };
  };
  const now = Date.parse('2027-01-01T00:20:00+05:30');
  const { quote } = (await readQuotes([share('NSE_EQ|night')], {}, after, { now: () => now }))['NSE_EQ|night'];
  assert.deepEqual([quote.price, quote.base, asked.length], [110, 100, 2]);
});

const candle = (time, close, open = close) => [time, open, Math.max(open, close), Math.min(open, close), close, 10, 0];
const upstox = (minutes, days) => async (url) => ({ status: 200, body: { data: { candles: url.includes('/intraday/') ? minutes : days } } });

test('reads Indian prices by the minute without a key', async () => {
  const minutes = [candle('2026-12-31T11:00:00+05:30', 12), candle('2026-12-31T09:15:00+05:30', 11, 10.5)];
  const days = [candle('2026-12-30T00:00:00+05:30', 10), candle('2026-12-29T00:00:00+05:30', 9)];
  const now = Date.parse('2026-12-31T11:01:00+05:30');
  const { quote } = (await readQuotes([share('NSE_EQ|open')], {}, upstox(minutes, days), { now: () => now }))['NSE_EQ|open'];
  assert.deepEqual([quote.price, quote.base, quote.open, quote.volume, quote.source], [12, 10, 10.5, 20, 'upstox_open']);
  assert.equal(freshness(quote, 'nse_equity', 60_000, now), 'live');

  const evening = Date.parse('2026-12-31T20:00:00+05:30');
  const settled = [candle('2026-12-31T00:00:00+05:30', 13), ...days];
  const closed = (await readQuotes([share('NSE_EQ|closed')], {}, upstox(minutes, settled), { now: () => evening }))['NSE_EQ|closed'].quote;
  assert.deepEqual([closed.price, closed.base, closed.as_of], [13, 10, '2026-12-31T10:00:00.000Z']);
  assert.equal(freshness(closed, 'nse_equity', 60_000, evening), 'closed');
});

test('a foreign session that runs past midnight keeps its own day', async () => {
  const sp = { ...share('GLOBAL_INDEX|x'), segment: 'world_index' };
  const days = [candle('2026-12-30T00:00:00+05:30', 100)];
  const read = async (minutes, at) => {
    const now = Date.parse(at);
    const instrument = { ...sp, ids: { upstox: `GLOBAL_INDEX|${at}` } };
    return Object.values(await readQuotes([instrument], {}, upstox(minutes, days), { now: () => now }))[0].quote;
  };
  const early = await read([candle('2027-01-01T01:59:00+05:30', 102), candle('2027-01-01T00:00:00+05:30', 101)], '2027-01-01T09:00:00+05:30');
  assert.deepEqual([early.price, early.base, early.open, early.currency], [102, 100, null, null]);
  assert.equal(freshness(early, 'world_index', 60_000, Date.parse('2027-01-01T09:01:00+05:30')), 'latest');
  const evening = await read([candle('2026-12-31T19:01:00+05:30', 103), candle('2026-12-31T01:00:00+05:30', 90)], '2026-12-31T19:02:00+05:30');
  assert.deepEqual([evening.price, evening.open], [103, 103]);
});

test('reads coins, currencies, funds and yields without keys', async () => {
  const bodies = {
    'api.coinpaprika.com': { id: 'btc-bitcoin', last_updated: '2026-12-31T17:51:05Z', quotes: { INR: { price: 101, percent_change_24h: 1 } } },
    'api.frankfurter.dev': [{ date: '2026-12-30', quote: 'INR', rate: 109 }, { date: '2026-12-31', quote: 'INR', rate: 110 }],
    'api.mfapi.in': { data: [{ date: '30-12-2026', nav: '95.5' }, { date: '29-12-2026', nav: '95.0' }] },
    'home.treasury.gov': 'Date,"3 Mo","10 Yr"\n12/30/2026,4.46,5.06\n12/29/2026,4.47,5.07\n',
    'data-api.ecb.europa.eu': 'KEY,FREQ\nk,B,U2,EUR,4F,G,S,SR_10Y,2026-12-29,3.3\nk,B,U2,EUR,4F,G,S,SR_10Y,2026-12-30,3.4\n',
  };
  const get = async (url) => ({ status: 200, body: bodies[new URL(url).hostname] });
  const now = Date.parse('2026-12-31T18:00:00Z');
  const list = [
    findMarkets('bitcoin')[0], findMarkets('euro')[0], findMarkets('us10y')[0], findMarkets('eu10y')[0],
    { segment: 'fund', symbol: 'F', name: 'F', isin: null, ids: { mfapi: '1' } },
  ];
  const readings = await readQuotes(list, {}, get, { now: () => now });
  assert.deepEqual(Object.values(readings).map((r) => r.error), [null, null, null, null, null]);
  assert.ok(Math.abs(readings.bitcoin.quote.base - 100) < 1e-9);
  assert.deepEqual([readings.EUR.quote.price, readings.EUR.quote.base, readings.EUR.quote.daily], [110, 109, true]);
  assert.deepEqual([readings['1'].quote.price, readings['1'].quote.as_of.slice(0, 10)], [95.5, '2026-12-30']);
  assert.equal(readings.EU10Y.quote.price, 3.4);
  const { quote } = readings.US10Y;
  assert.equal(formatPrice(quote.price, quote.currency, 'yield'), '5.06%');
  assert.equal(formatMove(changeOf(quote, 'yield'), 'yield'), '−0.01 points');
  assert.equal(whenText(quote, now), '30 Dec');
  assert.equal(freshness(quote, 'yield', 3_600_000, now), 'latest');
  assert.equal(freshness(quote, 'yield', 3_600_000, now + 11 * 3_600_000), 'stale');
});

test('dollar history of a coin becomes rupees', async () => {
  const get = async (url) => ({
    status: 200,
    body: url.includes('frankfurter')
      ? [{ date: '2026-12-25', quote: 'INR', rate: 90 }, { date: '2026-12-28', quote: 'INR', rate: 100 }]
      : ['2026-12-26', '2026-12-28'].map((day) => ({ timestamp: `${day}T00:00:00Z`, price: 2 })),
  });
  const candles = await readHistory(findMarkets('bitcoin')[0], {}, get);
  assert.deepEqual(candles.map((c) => c.close), [180, 200]);
});

test('coin search survives a source that fails', async () => {
  const body = { currencies: [{ id: 'a-a', symbol: 'A', name: 'A', is_active: false }, { id: 'b-b', symbol: 'B', name: 'B', is_active: true }] };
  assert.deepEqual((await searchCoins('ab', async () => ({ status: 200, body }))).map((i) => i.ids.coinpaprika), ['b-b']);
  assert.deepEqual(await searchCoins('ab', () => Promise.reject(new Error('offline'))), []);
});

test('tells failures apart', async () => {
  const fail = (status) => readQuotes([share('A')], { upstox: 'k' }, async () => ({ status, body: {} }));
  assert.equal((await fail(401)).A.error, 'login_needed');
  assert.equal((await fail(429)).A.error, 'rate_limited');
  const down = await readQuotes([share('A')], {}, () => Promise.reject(new Error('offline')));
  assert.equal(down.A.error, 'unreachable');
  assert.equal(pickSource(coin, {}), 'coingecko');
});

test('freshness follows the market', () => {
  const at = (as_of, segment, now, fetched_at = as_of) => freshness({ as_of, fetched_at }, segment, 30_000, Date.parse(now));
  assert.equal(at('2026-12-29T05:30:00Z', 'nse_equity', '2026-12-29T05:31:00Z'), 'live');
  assert.equal(at('2026-12-29T05:30:00Z', 'nse_equity', '2026-12-29T05:33:00Z'), 'stale');
  assert.equal(at('2027-01-25T09:59:00Z', 'nse_equity', '2027-01-26T06:00:00Z', '2027-01-25T11:00:00Z'), 'closed');
  assert.equal(at('2027-01-08T21:59:00Z', 'metal', '2027-01-08T21:59:30Z'), 'live');
  assert.equal(at('2027-01-08T21:59:00Z', 'metal', '2027-01-10T12:00:00Z', '2027-01-09T12:00:00Z'), 'closed');
  assert.equal(at('2027-01-10T23:01:00Z', 'metal', '2027-01-10T23:01:00Z'), 'live');
  assert.equal(at('2027-07-05T21:01:00Z', 'metal', '2027-07-05T21:02:00Z'), 'closed');
  assert.equal(at('2027-07-05T22:01:00Z', 'metal', '2027-07-05T22:02:00Z'), 'live');
  assert.equal(at('2027-01-03T10:00:00Z', 'crypto', '2027-01-03T10:01:00Z'), 'live');
});

test('signals compare a price with its own past', () => {
  const candles = Array.from({ length: 60 }, (_, i) => {
    const close = i % 2 ? 101 : 100;
    return { date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), open: close, high: close + 1, low: close - 1, close, volume: 1000 };
  });
  const quote = { price: 106.05, base: 101, open: 104, volume: 3000, currency: 'INR' };
  const result = signals(quote, candles, { today: '2026-12-29', closed: true });
  assert.deepEqual(result.items.map((s) => s.kind), ['move', 'high', 'volume', 'gap']);
  assert.match(result.items[0].title, /^Rose 5\.00%, about 5\.0 times its usual day$/);
  assert.deepEqual(signals({ ...quote, price: 100, open: 101 }, candles, { today: '2026-12-29' }).items, []);
  assert.equal(signals(quote, candles.slice(0, 5), { today: '2026-12-29' }).enough, false);
});

test('exchange names are readable', () => {
  const name = (text) => displayName({ name: text });
  assert.equal(name('HDFC BANK LTD'), 'HDFC Bank Ltd');
  assert.equal(name('ICICI PRU LIFE INS CO LTD.'), 'ICICI Pru Life Ins Co Ltd.');
  assert.equal(name('Tata Motors Limited'), 'Tata Motors Limited');
});

test('formats money the Indian way', () => {
  assert.equal(formatPrice(4476482.64, 'INR'), '₹44,76,482.64');
  assert.equal(formatPrice(25274.85, 'INR', 'nse_index'), '25,274.85');
  assert.equal(formatPrice(3547.483, 'USD'), '$3,547.48');
  assert.equal(formatPrice(0.00001234, 'USD'), '$0.00001234');
  assert.equal(formatPercent(-1.234), '−1.23%');
  assert.equal(formatPercent(0.001), '0.00%');
});

const us = { segment: 'us_equity', symbol: 'AAPL', name: 'Apple Inc.', isin: null, ids: { alpaca: 'AAPL' } };

test('reads US shares live and at the official close', async () => {
  const bar = (day, c) => ({ t: `${day}T05:00:00Z`, o: c - 1, h: c + 1, l: c - 2, c, v: 1000, n: 1, vw: c });
  const bars = [bar('2026-12-31', 100), bar('2027-01-04', 102)];
  const ask = async (trade, time, status = 200) => {
    const answer = async (url, headers) => {
      assert.deepEqual([headers['APCA-API-KEY-ID'], headers['APCA-API-SECRET-KEY']], ['id', 'secret']);
      return { status, body: url.includes('/bars?') ? { bars: { AAPL: bars }, next_page_token: null } : { trades: { AAPL: trade } } };
    };
    return (await readQuotes([us], { alpaca: 'id:secret' }, answer, { now: () => Date.parse(time) })).AAPL;
  };
  // 1 January is a holiday, so Monday is measured from 31 December.
  const { quote } = await ask({ t: '2027-01-04T15:59:30.123456789Z', p: 104 }, '2027-01-04T16:00:00Z');
  assert.deepEqual([quote.price, quote.base, quote.high, quote.currency], [104, 100, 104, 'USD']);
  assert.equal(freshness(quote, 'us_equity', 60_000, Date.parse('2027-01-04T16:00:00Z')), 'live');
  const late = (await ask({ t: '2027-01-04T22:30:00Z', p: 90 }, '2027-01-05T02:00:00Z')).quote;
  assert.deepEqual([late.price, late.as_of], [102, '2027-01-04T21:00:00.000Z']);
  assert.equal(freshness(late, 'us_equity', 60_000, Date.parse('2027-01-05T02:00:00Z')), 'closed');
  const quiet = (await ask({ t: '2027-01-04T15:00:00Z', p: 99 }, '2027-01-04T18:00:00Z')).quote;
  assert.deepEqual([quiet.price, quiet.as_of], [102, '2027-01-04T17:44:00.000Z']);
  assert.equal((await ask(null, '2027-01-04T18:00:00Z', 403)).error, 'login_needed');
  assert.equal((await readQuotes([us], {}, ask)).AAPL.error, 'key_needed');
});

test('US yields survive the first days of a year', async () => {
  const yields = async (url) => (url.includes('/2027/') ? { status: 404, body: null } : { status: 200, body: 'Date,"10 Yr"\n12/31/2026,4.20\n12/30/2026,4.10\n' });
  const ten = { segment: 'yield', symbol: 'US10Y', name: '', isin: null, ids: { treasury: 'US10Y' } };
  const { quote } = (await readQuotes([ten], {}, yields, { now: () => Date.parse('2027-01-01T12:00:00Z') })).US10Y;
  assert.deepEqual([quote.price, quote.base], [4.2, 4.1]);
});

test('a widget shares its list in both directions', async () => {
  let saved = { version: 3, data: { watchlist: [1] } };
  const send = async (method, _url, _headers, body) => {
    if (method === 'GET') return { status: 200, body: saved };
    const { version, data } = JSON.parse(body);
    if (version !== saved.version) return { status: 409, body: saved };
    saved = { version: version + 1, data };
    return { status: 200, body: { version: saved.version } };
  };
  const sync = (list, state) => syncList('http://s', 'code', list, state, send);
  let next = await sync('[9]', null);
  assert.equal(next.list, '[1]');
  next = await sync('[1,2]', next.state);
  assert.deepEqual([next.list, saved], ['[1,2]', { version: 4, data: { watchlist: [1, 2] } }]);
  const old = next.state;
  saved = { version: 5, data: { watchlist: [7] } };
  assert.equal((await sync('[1,2,3]', old)).list, '[7]');
  assert.equal((await sync('[1,2]', old)).list, '[7]');
});

test('the keyed source fills in the previous close of an index', async () => {
  const index = { ...share('NSE_INDEX|Filled'), segment: 'nse_index' };
  const answer = async (url) => ({
    status: 200,
    body: { data: url.includes('/quotes') ? { a: { instrument_token: 'NSE_INDEX|Filled', last_price: 110, last_trade_time: `${Date.parse('2026-12-31T15:00:00+05:30')}` } }
      : { candles: [candle('2026-12-31T00:00:00+05:30', 109, 1), candle('2026-12-30T00:00:00+05:30', 100, 99)] } },
  });
  const now = Date.parse('2026-12-31T15:01:00+05:30');
  const { quote } = (await readQuotes([index], { upstox: 'k' }, answer, { now: () => now }))['NSE_INDEX|Filled'];
  assert.deepEqual([quote.price, quote.base], [110, 100]);
});

test('a holiday abroad keeps the last real move', async () => {
  const dax = { ...share('GLOBAL_INDEX|holiday'), segment: 'world_index' };
  const days = [candle('2026-12-31T00:00:00+05:30', 105), candle('2026-12-30T00:00:00+05:30', 105), candle('2026-12-29T00:00:00+05:30', 100, 98)];
  const now = Date.parse('2027-01-01T18:00:00+05:30');
  const { quote } = (await readQuotes([dax], {}, upstox([], days), { now: () => now }))['GLOBAL_INDEX|holiday'];
  assert.deepEqual([quote.price, quote.base, quote.as_of.slice(0, 10)], [105, 100, '2026-12-30']);
});

test('one Treasury table serves every yield', async () => {
  let asked = 0;
  const table = async () => { asked++; return { status: 200, body: 'Date,"2 Yr","10 Yr"\n12/31/2026,4.00,4.20\n12/30/2026,3.90,4.10\n' }; };
  const yieldOf = (id) => ({ segment: 'yield', symbol: id, name: '', isin: null, ids: { treasury: id } });
  const now = Date.parse('2026-12-31T22:00:00Z');
  const found = await Promise.all(['US2Y', 'US10Y'].map((id) => readHistory(yieldOf(id), {}, table, { now })));
  assert.deepEqual([found[0].at(-1).close, found[1].at(-1).close, asked], [4, 4.2, 2]);
});

const days = (n, close, end = Date.UTC(2026, 11, 31)) =>
  Array.from({ length: n }, (_, i) => ({ date: new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10), open: null, high: null, low: null, close: close(i), volume: null }));

test('spans and places are measured from real closes', () => {
  const now = Date.UTC(2027, 0, 1);
  const line = days(366, (i) => 100 + i);
  assert.ok(Math.abs(moveOver(line, 202, 365, 'nse_index', now) - 100) < 1e-9);
  assert.equal(moveOver(days(20, () => 100), 110, 92, 'nse_index', now), null);
  assert.ok(Math.abs(moveOver(line, 5, 30, 'yield', now) - (5 - 436)) < 1e-9);
  assert.equal(placeInYear(line, 100 + 365 / 2).at, 0.5);
  const wave = days(366, (i) => 100 + 10 * Math.sin(i / 9));
  assert.ok(together(wave, wave) > 0.999);
  assert.ok(together(wave, days(366, (i) => 100 - 10 * Math.sin(i / 9))) < -0.9);
  assert.equal(together(wave, days(60, () => 1)), null);
});

test('findings state facts and never advise', () => {
  const row = (symbol, more) => ({ symbol, name: symbol, segment: 'world_index', price: 100, day: null, month: null, quarter: null, year: null, candles: [], ...more });
  const world = ['A', 'B', 'C', 'D'].map((s, i) => row(s, { day: i ? -i : 0.5 }));
  assert.equal(readings.world(world).title, '3 of 4 world markets fell');
  assert.match(readings.world(world).detail, /D, −3\.00%/);
  assert.equal(readings.world(world.slice(2)), null);
  const vix = row('INDIA VIX', { price: 12, candles: days(247, (i) => (i < 200 ? 15 : 10)) });
  assert.match(readings.swings(vix).title, /calmer than usual/);
  assert.match(readings.swings(vix).detail, /about 3\.5% either way/);
  const bonds = [row('US2Y', { segment: 'yield', price: 5 }), row('US10Y', { segment: 'yield', price: 4.5 })];
  assert.match(readings.curve(bonds).title, /Short US bonds pay more/);
  const series = (id, unit, points) => ({ id, unit, name: id, period: 'month', points });
  const economy = [series('US_RATE', '%', [['2026-12-30', 4.14]]), series('US_INFLATION', '%', [['2026-11-01', 3.7]])];
  assert.match(readEconomy(economy)[0].title, /0\.4 points above inflation/);
  const read = readSeries(series('ICSA', 'one', [['a', 100], ['b', 110], ['c', 120], ['d', 130]]));
  assert.equal(read.text, 'The highest of the last 4 months, after 3 rises in a row.');
});
