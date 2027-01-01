import { ask, closeOnly, date, DAY, HOUR, published, YEAR } from './common.js';

const fundUrl = (code, now, days) =>
  `https://api.mfapi.in/mf/${encodeURIComponent(code)}?startDate=${date(now - days * DAY)}&endDate=${date(now)}`;

const fundValues = (body) =>
  body.data
    .map((row) => closeOnly(row.date.split('-').reverse().join('-'), Number(row.nav)))
    .filter((day) => day.close > 0)
    .reverse();

export const mfapi = {
  name: 'mfapi.in',
  segments: ['fund'],
  idKey: 'mfapi',
  needsKey: false,
  pollEvery: HOUR,
  batch: 1,
  credit: { text: 'Fund values from AMFI through mfapi.in', url: 'https://www.mfapi.in' },
  request: (ids, { now }) => ({ url: fundUrl(ids[0], now, 21), headers: {} }),
  parse: (body, { ids, now }) => ({ [ids[0]]: published(fundValues(body), { currency: 'INR', source: 'mfapi', now }) }),
};

export const fundHistory = async (code, get, now) => fundValues(await ask(get, fundUrl(code, now, YEAR)));
