export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const YEAR = 366;
export const json = { headers: { Accept: 'application/json' } };
export const positive = (value) => (value > 0 ? value : null);
export const iso = (ms) => new Date(ms).toISOString();
export const date = (ms) => iso(ms).slice(0, 10);
export const list = (ids) => encodeURIComponent(ids.join(','));
export const blank = { base: null, open: null, high: null, low: null, volume: null, as_of: null, daily: false };

export function errorFor(status) {
  if (status === 401) return 'login_needed';
  if (status === 403) return 'no_permission';
  // CoinPaprika answers 402 once the free monthly allowance is used up.
  if (status === 429 || status === 402) return 'rate_limited';
  // Upstox answers 400 for a contract that has expired.
  if (status === 400 || status === 404) return 'no_data';
  return 'failed';
}

export class Problem extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export async function ask(get, url, { headers = {}, text = false, badKey } = {}) {
  const reply = await get(url, headers, text).catch(() => null);
  if (!reply) throw new Problem('unreachable');
  if (reply.status === badKey) throw new Problem('login_needed');
  if (reply.status !== 200) throw new Problem(errorFor(reply.status));
  return reply.body;
}

/** Turns daily values, oldest first, into a quote for sources that publish once a day. */
export function published(days, { currency, source, now }) {
  const last = days[days.length - 1];
  if (!last) return null;
  return {
    ...blank,
    price: last.close,
    currency,
    base: days[days.length - 2]?.close ?? null,
    source,
    as_of: iso(Date.parse(last.date)),
    daily: true,
    fetched_at: iso(now),
  };
}

export const closeOnly = (day, close) => ({ date: day, open: null, high: null, low: null, close, volume: null });
