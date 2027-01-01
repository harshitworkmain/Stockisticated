const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const INDIA = 330 * MINUTE;

// Same for NSE and BSE. From NSE circular CMTR78111, weekdays only.
const INDIA_HOLIDAYS = [
  '2027-01-26', '2027-03-10', '2027-03-22', '2027-03-26', '2027-04-14',
  '2027-04-15', '2027-04-19', '2027-05-17', '2027-06-16', '2027-10-29',
];

// From the NYSE Group calendar of 22 December 2026. Nasdaq keeps the same days.
const US_HOLIDAYS = [
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',
];
const US_SHORT_DAYS = ['2027-11-26', '2028-07-03', '2028-11-24'];

const MAX_TRADE_AGE = 15 * MINUTE;

const midnight = (ms) => Math.floor(ms / DAY) * DAY;
const isWeekend = (day) => [0, 6].includes(new Date(day).getUTCDay());
const isoDate = (day) => new Date(day).toISOString().slice(0, 10);

function nthSunday(year, month, n) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return Date.UTC(year, month, 1 + ((7 - first) % 7) + 7 * (n - 1));
}

// Written out because the KDE widget's JavaScript has no time zone data.
function newYorkOffset(ms) {
  const year = new Date(ms).getUTCFullYear();
  const summer = ms >= nthSunday(year, 2, 2) + 7 * 60 * MINUTE && ms < nthSunday(year, 10, 1) + 6 * 60 * MINUTE;
  return (summer ? -4 : -5) * 60 * MINUTE;
}

function indiaSession(day) {
  if (isWeekend(day) || INDIA_HOLIDAYS.includes(isoDate(day))) return null;
  return [day + 555 * MINUTE - INDIA, day + 930 * MINUTE - INDIA];
}

const fromNewYork = (local) => local - newYorkOffset(local + 5 * 60 * MINUTE);

function usSession(day) {
  if (isWeekend(day) || US_HOLIDAYS.includes(isoDate(day))) return null;
  return [fromNewYork(day + 570 * MINUTE), fromNewYork(day + (US_SHORT_DAYS.includes(isoDate(day)) ? 780 : 960) * MINUTE)];
}

function metalsSession(day) {
  if (isWeekend(day)) return null;
  return [fromNewYork(day - 6 * 60 * MINUTE), fromNewYork(day + 17 * 60 * MINUTE)];
}

const ALWAYS = [-Infinity, Infinity];
const hasSessions = (segment) => segment === 'metal' || segment === 'us_equity' || /^[nb]se_/.test(segment);

export function latestSession(segment, now) {
  if (!hasSessions(segment)) return ALWAYS;
  const session = { metal: metalsSession, us_equity: usSession }[segment];
  const today = midnight(now + (session ? newYorkOffset(now) : INDIA));
  for (let back = -1; back < 30; back++) {
    const times = (session ?? indiaSession)(today - back * DAY);
    if (times && times[0] <= now) return times;
  }
  return ALWAYS;
}

export function isOpen(segment, now = Date.now()) {
  return now < latestSession(segment, now)[1];
}

/** Close of the trading day `day` (YYYY-MM-DD), in milliseconds. */
export function indiaClose(day) {
  return Date.parse(day) + 930 * MINUTE - INDIA;
}

/** Close of a New York trading day. */
export const usClose = (day) => usSession(Date.parse(day))?.[1] ?? null;

/** The trading day of a time in Upstox data. Foreign sessions run until about 02:45 in India. */
export const upstoxDay = (ms) => isoDate(ms + INDIA - 180 * MINUTE);

/** Whether `day` is the last session of an exchange that has closed since, so its price is final. */
export function isSettled(segment, day, now) {
  const [open, close] = latestSession(segment, now);
  return close < now && upstoxDay(open) === day;
}

/** From midnight on, a session is only in Upstox's daily prices, no longer in the minutes. */
export function missesLastSession(days, now) {
  const session = upstoxDay(latestSession('nse_equity', now)[0]);
  return session < isoDate(now + INDIA) && !(days.length > 0 && days[days.length - 1].date >= session);
}

/** The trading day a quote belongs to, to compare it with the days before. */
export function tradingDay(quote) {
  const at = Date.parse(quote.as_of ?? quote.fetched_at);
  return quote.source.startsWith('upstox') || quote.source === 'angel_one' ? (quote.daily ? isoDate(at) : upstoxDay(at)) : isoDate(at);
}

/** Same rules as `Quote::freshness` in the Rust engine. */
export function freshness(quote, segment, pollEvery, now = Date.now()) {
  if (!quote.as_of) return 'unknown';
  const asOf = Date.parse(quote.as_of);
  const fetched = Date.parse(quote.fetched_at);
  const recent = now - fetched <= pollEvery * 3;
  const trading = !quote.daily && now - asOf <= Math.max(MAX_TRADE_AGE, pollEvery + 10 * MINUTE);
  if (quote.daily || (!hasSessions(segment) && segment !== 'crypto')) {
    if (!recent) return 'stale';
    return trading ? 'live' : 'latest';
  }
  const [open, close] = latestSession(segment, now);
  if (asOf < open) return 'stale';
  if (now >= close) return fetched >= close ? 'closed' : 'stale';
  return recent && trading ? 'live' : 'stale';
}
