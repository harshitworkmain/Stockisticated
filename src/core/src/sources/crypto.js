import { ask, blank, closeOnly, date, DAY, iso, list, positive, YEAR } from './common.js';
import { ratesHistory } from './rates.js';

export const coingecko = {
  name: 'CoinGecko',
  segments: ['crypto'],
  idKey: 'coingecko',
  needsKey: true,
  pollEvery: 300_000,
  batch: 250,
  credit: { text: 'Data provided by CoinGecko', url: 'https://www.coingecko.com' },
  request: (ids, { key, currency = 'INR' }) => ({
    url:
      `https://api.coingecko.com/api/v3/simple/price?ids=${list(ids)}&vs_currencies=${currency.toLowerCase()}` +
      '&include_24hr_change=true&include_last_updated_at=true&precision=full',
    headers: { 'x-cg-demo-api-key': key },
  }),
  parse(body, { now, currency = 'INR' }) {
    const quotes = {};
    const code = currency.toLowerCase();
    for (const [id, coin] of Object.entries(body)) {
      if (!positive(coin[code])) continue;
      const change = coin[`${code}_24h_change`];
      quotes[id] = {
        ...blank,
        price: coin[code],
        currency,
        base: change == null ? null : positive(coin[code] / (1 + change / 100)),
        source: 'coingecko',
        as_of: coin.last_updated_at ? iso(coin.last_updated_at * 1000) : null,
        fetched_at: iso(now),
      };
    }
    return quotes;
  },
};

export const coinpaprika = {
  name: 'CoinPaprika',
  segments: ['crypto'],
  idKey: 'coinpaprika',
  needsKey: false,
  pollEvery: 900_000,
  batch: 1,
  credit: { text: 'Powered by CoinPaprika', url: 'https://coinpaprika.com' },
  request: (ids, { currency = 'INR' }) => ({
    url: `https://api.coinpaprika.com/v1/tickers/${encodeURIComponent(ids[0])}?quotes=${currency}`,
    headers: {},
  }),
  parse(body, { now, currency = 'INR' }) {
    const { price, percent_change_24h: change } = body.quotes[currency];
    if (!positive(price)) return {};
    return {
      [body.id]: {
        ...blank,
        price,
        currency,
        base: change == null ? null : positive(price / (1 + change / 100)),
        source: 'coinpaprika',
        as_of: body.last_updated ?? null,
        fetched_at: iso(now),
      },
    };
  },
};

export async function coingeckoHistory(id, key, get, currency) {
  const body = await ask(
    get,
    `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}` +
      `/market_chart?vs_currency=${currency.toLowerCase()}&days=365&interval=daily`,
    { headers: { 'x-cg-demo-api-key': key } },
  );
  // The last point is the price right now, not a finished day.
  return body.prices.slice(0, -1).map(([time, close]) => closeOnly(date(time), close));
}

export async function coinpaprikaHistory(id, get, now, currency) {
  const url =
    `https://api.coinpaprika.com/v1/tickers/${encodeURIComponent(id)}/historical` +
    `?start=${date(now - 364 * DAY)}&interval=1d&quote=usd`;
  // Its free history is in dollars only.
  const [coins, dollar] = await Promise.all([ask(get, url), currency === 'USD' ? null : ratesHistory('USD', get, now, YEAR + 7)]);
  return inRupees(coins.map((c) => closeOnly(c.timestamp.slice(0, 10), c.price)), dollar);
}

function inRupees(days, dollar) {
  if (!dollar) return days;
  let at = 0;
  return days
    .map((day) => {
      while (at + 1 < dollar.length && dollar[at + 1].date <= day.date) at++;
      return dollar[at] ? { ...day, close: day.close * dollar[at].close } : null;
    })
    .filter(Boolean);
}

/** Finds coins at CoinPaprika. The other lists are searched on the server or the device. */
export async function searchCoins(query, get) {
  if (query.trim().length < 2) return [];
  try {
    const url = `https://api.coinpaprika.com/v1/search/?q=${encodeURIComponent(query.trim())}&c=currencies&limit=20`;
    const { currencies } = await ask(get, url);
    return currencies.filter((c) => c.is_active).map(({ id, symbol, name }) => ({
      segment: 'crypto', symbol, name, isin: null, ids: { coinpaprika: id },
    }));
  } catch {
    return [];
  }
}
