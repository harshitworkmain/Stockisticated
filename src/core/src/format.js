const SYMBOLS = { INR: '₹', USD: '$' };

function group(digits, indian) {
  if (!indian || digits.length <= 3) return digits.replace(/\B(?=(\d{3})+$)/g, ',');
  return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')},${digits.slice(-3)}`;
}

export function formatNumber(value, decimals = 2, indian = true) {
  const [whole, rest] = Math.abs(value).toFixed(decimals).split('.');
  return `${value < 0 ? '−' : ''}${group(whole, indian)}${rest ? `.${rest}` : ''}`;
}

/** Index levels are points, so they get no currency sign. */
export function formatPrice(value, currency, segment) {
  if (segment === 'yield') return `${formatNumber(value)}%`;
  const size = Math.abs(value);
  const decimals = size >= 1 ? 2 : size >= 0.01 ? 4 : 8;
  return `${segment?.endsWith('_index') ? '' : SYMBOLS[currency] ?? ''}${formatNumber(value, decimals, currency === 'INR')}`;
}

export function formatPercent(value, sign = true) {
  const text = `${formatNumber(Math.abs(value))}%`;
  if (!sign || text === '0.00%') return text;
  return `${value < 0 ? '−' : '+'}${text}`;
}

/** A bond yield is already a percentage, so its change is given in points. */
export const moveBetween = (from, to, segment) => (segment === 'yield' ? to - from : (to / from - 1) * 100);

export const changeOf = (quote, segment) => (quote?.base ? moveBetween(quote.base, quote.price, segment) : null);

export function formatMove(value, segment, sign = true) {
  return segment === 'yield' ? formatPercent(value, sign).replace('%', ' points') : formatPercent(value, sign);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => (n < 10 ? `0${n}` : `${n}`);

/** The time of a price, or only its date for values published once a day. */
export function whenText(quote, now = Date.now()) {
  const at = new Date(quote.as_of ?? quote.fetched_at);
  if (quote.daily) return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return at.toDateString() === new Date(now).toDateString() ? time : `${at.getDate()} ${MONTHS[at.getMonth()]}, ${time}`;
}

export const segmentText = {
  nse_equity: 'NSE', nse_index: 'NSE index', nse_derivative: 'NSE F&O',
  bse_equity: 'BSE', bse_index: 'BSE index', bse_derivative: 'BSE F&O',
  us_equity: 'US', bond: 'Bond', commodity: 'Commodity F&O', world_index: 'World index', world_commodity: 'Commodity',
  currency: 'Currency', fund: 'Mutual fund', yield: 'Bond yield', crypto: 'Crypto', metal: 'Metal',
};

export const errorText = {
  key_needed: 'Add a free key in Settings to see this price',
  login_needed: 'Login expired. Sign in again in Settings',
  no_permission: 'Your account has no access to this price',
  rate_limited: 'Too many requests. Trying again soon',
  no_data: 'The source has no price for this',
  not_covered: 'No connected source covers this',
  unreachable: "Can't reach the price source",
  failed: 'The price source had a problem',
};

export const freshnessText = {
  live: 'Live',
  closed: 'Market closed',
  latest: 'Latest',
  stale: 'Old price',
  unknown: 'Time not given',
};

const INITIALS = new Set(['ICICI', 'IDBI', 'IIFL', 'IRCTC', 'ITC', 'LIC', 'ONGC', 'SAIL', 'SBI', 'UCO', 'UPL', 'UTI', 'AMC', 'ETF', 'IDFC', 'IOC', 'IRFC', 'INOX', 'IEX', 'AU', 'II', 'III']);

/** Exchanges list most names in capitals. */
export function displayName({ name }) {
  if (name !== name.toUpperCase()) return name;
  return name.replace(/[A-Z]+/g, (word) => {
    const spelled = INITIALS.has(word) || (!/[AEIOUY]/.test(word) && word !== 'LTD');
    return spelled ? word : word[0] + word.slice(1).toLowerCase();
  });
}

/** What a list shows next to the symbol. A fund's symbol is already the start of its name. */
export const detailName = (instrument) =>
  instrument.segment === 'fund' ? instrument.name.slice(instrument.symbol.length).replace(/^[\s-]+/, '') || 'Mutual fund' : displayName(instrument);
