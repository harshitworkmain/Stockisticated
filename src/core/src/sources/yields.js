import { ask, closeOnly, date, DAY, HOUR, published, YEAR } from './common.js';

const TREASURY = { US3M: '3 Mo', US2Y: '2 Yr', US5Y: '5 Yr', US10Y: '10 Yr', US30Y: '30 Yr' };
const tables = new Map();

/** One table per calendar year, so early January needs last year's too. Every yield is in the same table. */
function treasuryTables(get, now, days) {
  const first = new Date(now - days * DAY).getUTCFullYear();
  const years = [];
  for (let year = first; year <= new Date(now).getUTCFullYear(); year++) years.push(year);
  return Promise.all(years.map((year) => {
    const known = tables.get(year);
    if (known && known.get === get && now >= known.at && now < known.at + HOUR - 60_000) return known.table;
    const table = ask(
      get,
      'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/' +
        `${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`,
      { text: true },
    ).catch((problem) => {
      // A new year has no table until its first trading day.
      if (problem.code === 'no_data') return '';
      tables.delete(year);
      throw problem;
    });
    tables.set(year, { get, at: now, table });
    return table;
  }));
}

function treasuryYields(tables, id) {
  const days = [];
  tables.forEach((table) => {
    const rows = table.trim().split('\n').map((line) => line.replace(/["\r]/g, '').split(','));
    const at = rows[0].indexOf(TREASURY[id]);
    rows.slice(1).reverse().forEach((row) => {
      const parts = row[0].split('/');
      if (row[at]) days.push(closeOnly(`${parts[2]}-${parts[0]}-${parts[1]}`, Number(row[at])));
    });
  });
  return days;
}

const ecbUrl = (ids, count) =>
  `https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.${ids.map((id) => `SR_${id.slice(2)}`).join('+')}` +
  `?lastNObservations=${count}&format=csvdata&detail=dataonly`;

function ecbYields(body, id) {
  return body
    .trim()
    .split('\n')
    .map((line) => line.trim().split(','))
    .filter((row) => row[7] === `SR_${id.slice(2)}` && row[9])
    .map((row) => closeOnly(row[8], Number(row[9])));
}

export const treasury = {
  name: 'US Treasury',
  segments: ['yield'],
  idKey: 'treasury',
  needsKey: false,
  pollEvery: HOUR,
  batch: 20,
  credit: { text: 'Yields from the US Treasury', url: 'https://home.treasury.gov' },
  async read(members, { get, now }) {
    const quotes = {};
    const tables = await treasuryTables(get, now, 21);
    members.forEach(({ ids }) => {
      quotes[ids.treasury] = published(treasuryYields(tables, ids.treasury), { currency: null, source: 'treasury', now });
    });
    return quotes;
  },
};

export const ecb = {
  name: 'European Central Bank',
  segments: ['yield'],
  idKey: 'ecb',
  needsKey: false,
  pollEvery: HOUR,
  batch: 20,
  credit: { text: 'Source: ECB statistics.', url: 'https://data.ecb.europa.eu' },
  request: (ids) => ({ url: ecbUrl(ids, 2), headers: {}, text: true }),
  parse(body, { ids, now }) {
    const quotes = {};
    ids.forEach((id) => {
      quotes[id] = published(ecbYields(body, id), { currency: null, source: 'ecb', now });
    });
    return quotes;
  },
};

export async function treasuryHistory(id, get, now) {
  const from = date(now - YEAR * DAY);
  return treasuryYields(await treasuryTables(get, now, YEAR), id).filter((day) => day.date >= from);
}

export const ecbHistory = async (id, get) => ecbYields(await ask(get, ecbUrl([id], 262), { text: true }), id);
