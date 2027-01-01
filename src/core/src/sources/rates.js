import { ask, blank, closeOnly, date, DAY, HOUR, iso, positive, published, YEAR } from './common.js';

/** Metals are priced in dollars an ounce, currencies in rupees. */
const priced = (code) => (/^XA[UG]$/.test(code) ? 'USD' : 'INR');

const ratesUrl = (code, now, days) =>
  `https://api.frankfurter.dev/v2/rates?base=${encodeURIComponent(code)}&quotes=${priced(code)}&from=${date(now - days * DAY)}`;

// Weekend rows repeat Friday's, which would make a usual day look smaller than it is.
const rates = (body) =>
  body.filter((row) => ![0, 6].includes(new Date(row.date).getUTCDay())).map((row) => closeOnly(row.date, row.rate));

let metal = null;

/** MetalCharts has no past prices without a key, so gold is measured from the central banks' daily rate. */
async function metalDays(get, now) {
  if (!metal || now < metal.at || now >= metal.at + HOUR) {
    const body = await ask(get, ratesUrl('XAU', now, 14)).catch(() => null);
    if (!body) return metal?.days ?? [];
    metal = { at: now, days: rates(body) };
  }
  return metal.days;
}

export const metalcharts = {
  name: 'MetalCharts',
  segments: ['metal'],
  idKey: 'metalcharts',
  needsKey: false,
  pollEvery: 120_000,
  batch: 1,
  credit: { text: 'Metal prices by MetalCharts', url: 'https://metalcharts.org' },
  async read(members, { get, now }) {
    const [body, days] = await Promise.all([ask(get, 'https://api.metalcharts.org/v1/gold'), metalDays(get, now)]);
    if (body.currency !== 'USD' || body.unit !== 'toz' || !positive(body.price)) return {};
    return {
      [body.symbol]: {
        ...blank,
        price: body.price,
        currency: 'USD',
        base: days.filter((d) => d.date < date(now)).pop()?.close ?? null,
        source: 'metalcharts',
        as_of: body.timestamp ?? null,
        fetched_at: iso(now),
      },
    };
  },
};

export const frankfurter = {
  name: 'Frankfurter',
  segments: ['currency', 'metal'],
  idKey: 'frankfurter',
  needsKey: false,
  pollEvery: HOUR,
  batch: 1,
  credit: { text: 'Central bank rates from Frankfurter', url: 'https://frankfurter.dev' },
  request: (ids, { now }) => ({ url: ratesUrl(ids[0], now, 14), headers: {} }),
  parse: (body, { ids, now }) => ({ [ids[0]]: published(rates(body), { currency: priced(ids[0]), source: 'frankfurter', now }) }),
};

export const ratesHistory = async (code, get, now, days = YEAR) => rates(await ask(get, ratesUrl(code, now, days)));
