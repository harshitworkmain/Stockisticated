import { formatMove, formatNumber, formatPercent, moveBetween } from './format.js';

const DAY = 86_400_000;
const time = (day) => Date.parse(day);

/** How far a price has come in `days` days, measured from the last close at or before then. */
export function moveOver(candles, price, days, segment, now = Date.now()) {
  const from = now - days * DAY;
  let start = null;
  for (const candle of candles) {
    if (time(candle.date) > from) break;
    start = candle;
  }
  // A short history can't stand in for a longer span.
  if (!start || from - time(start.date) > 12 * DAY || !price) return null;
  return moveBetween(start.close, price, segment);
}

/** Where a price sits between the lowest (0) and highest (1) of its past year. */
export function placeInYear(candles, price) {
  if (candles.length < 200) return null;
  const low = Math.min(price, ...candles.map((c) => c.low ?? c.close));
  const high = Math.max(price, ...candles.map((c) => c.high ?? c.close));
  return high > low ? { at: (price - low) / (high - low), low, high } : null;
}

/** The share of past days, 0 to 1, that closed below `value`. */
export const shareBelow = (candles, value) => (candles.length ? candles.filter((c) => c.close < value).length / candles.length : null);

/** Weekly changes keyed by week. Weeks even out markets that close hours apart. */
function weekly(candles) {
  const closes = new Map();
  candles.forEach(({ date, close }) => closes.set(Math.floor((time(date) / DAY + 3) / 7), close));
  const weeks = [...closes];
  return new Map(weeks.slice(1).flatMap(([week, close], i) => (week === weeks[i][0] + 1 ? [[week, close / weeks[i][1] - 1]] : [])));
}

/** Correlation of two instruments' weekly changes, from -1 to 1. */
export function together(a, b) {
  const [one, other] = [weekly(a), weekly(b)];
  const pairs = [...one].filter(([week]) => other.has(week)).map(([week, x]) => [x, other.get(week)]);
  if (pairs.length < 26) return null;
  const mean = (at) => pairs.reduce((sum, pair) => sum + pair[at], 0) / pairs.length;
  const [mx, my] = [mean(0), mean(1)];
  let [xy, xx, yy] = [0, 0, 0];
  pairs.forEach(([x, y]) => {
    xy += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
  });
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}

/** The value a series had `days` days before `now`. */
export function valueBefore(candles, days, now = Date.now()) {
  const from = now - days * DAY;
  const before = candles.filter((c) => time(c.date) <= from).pop();
  return before && from - time(before.date) <= 12 * DAY ? before.close : null;
}

const byMove = (rows) => rows.filter((r) => r.move !== null).sort((a, b) => b.move - a.move);

/**
 * Plain sentences about a set of markets. A row is `{symbol, name, segment, price, day, month, quarter, year, candles}`,
 * where the spans are changes. Every sentence states what the figures show and how to read them, never what to do.
 */
export const readings = {
  world(rows) {
    const moved = byMove(rows.map((r) => ({ ...r, move: r.day })));
    if (moved.length < 4) return null;
    const up = moved.filter((r) => r.move >= 0.005).length;
    const down = moved.filter((r) => r.move <= -0.005).length;
    const most = moved.reduce((a, b) => (Math.abs(b.move) > Math.abs(a.move) ? b : a));
    const title = up === down ? `World markets were split, ${up} up and ${down} down`
      : up > down ? `${up} of ${moved.length} world markets rose` : `${down} of ${moved.length} world markets fell`;
    return {
      title,
      detail: `In each one’s latest session. The biggest move was the ${most.symbol}, ${formatPercent(most.move)}.`,
    };
  },

  sectors(rows, span = 'month', words = 'over a month') {
    const moved = byMove(rows.map((r) => ({ ...r, move: r[span] })));
    if (moved.length < 4) return null;
    const [best, worst] = [moved[0], moved[moved.length - 1]];
    const up = moved.filter((r) => r.move > 0).length;
    return {
      title: `${up} of ${moved.length} Indian sectors rose ${words}`,
      detail: `${best.name} did best, ${formatPercent(best.move)}, and ${worst.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} did worst, ${formatPercent(worst.move)}. `
        + (up === moved.length || !up ? 'The move was shared by all of them.'
          : best.move - worst.move >= 8 ? 'A wide gap like this means the sector mattered more than the market as a whole.'
            : 'The gap between them is small, so most shares moved with the market.'),
    };
  },

  swings(vix) {
    if (!vix?.price || vix.candles.length < 200) return null;
    const below = shareBelow(vix.candles, vix.price);
    const month = vix.price / Math.sqrt(12);
    const calm = below < 0.3 ? 'calmer than usual' : below > 0.7 ? 'more nervous than usual' : 'about as calm as usual';
    return {
      title: `Traders in India are ${calm}`,
      detail: `Option prices point to the Nifty 50 moving within about ${formatNumber(month, 1)}% either way over the next 30 days. `
        + `That expectation is higher than on ${Math.round(below * 100)}% of days in the past year, and it can be wrong.`,
      month,
      below,
    };
  },

  sizes(nifty, small) {
    if (nifty?.quarter == null || small?.quarter == null) return null;
    const gap = small.quarter - nifty.quarter;
    if (Math.abs(gap) < 2) return null;
    return {
      title: `Smaller Indian companies did ${gap > 0 ? 'better' : 'worse'} than large ones`,
      detail: `Over three months the 100 smaller companies moved ${formatPercent(small.quarter)} and the Nifty 50 ${formatPercent(nifty.quarter)}. Smaller companies usually swing more both ways.`,
    };
  },

  rupee(rows) {
    const moved = byMove(rows.map((r) => ({ ...r, move: r.quarter })));
    if (moved.length < 5) return null;
    // A currency that costs more rupees means a weaker rupee.
    const weaker = moved.filter((r) => r.move > 0).length;
    const dollar = moved.find((r) => r.symbol === 'USD');
    const mostly = weaker * 2 >= moved.length;
    const agree = mostly ? weaker : moved.length - weaker;
    return {
      title: `The rupee ${mostly ? 'lost' : 'gained'} value against ${agree === moved.length ? `all ${agree}` : `${agree} of ${moved.length}`} currencies`,
      detail: `${dollar ? `A dollar costs ${formatPercent(Math.abs(dollar.move), false)} ${dollar.move > 0 ? 'more' : 'less'} than three months ago. ` : ''}`
        + (mostly ? 'A weaker rupee makes imports such as oil cost more, and raises the rupee value of what exporters earn abroad.'
          : 'A stronger rupee makes imports such as oil cheaper, and lowers the rupee value of what exporters earn abroad.'),
    };
  },

  oil(brent) {
    if (brent?.quarter == null || Math.abs(brent.quarter) < 5) return null;
    return {
      title: `Oil is ${formatPercent(Math.abs(brent.quarter), false)} ${brent.quarter > 0 ? 'dearer' : 'cheaper'} than three months ago`,
      detail: `India imports most of its oil, so a ${brent.quarter > 0 ? 'rise' : 'fall'} tends to ${brent.quarter > 0 ? 'add to' : 'ease'} fuel costs and the import bill, with a delay.`,
    };
  },

  gold(gold, nifty) {
    if (gold?.year == null || nifty?.year == null) return null;
    const ahead = gold.year > nifty.year;
    return {
      title: `Gold did ${ahead ? 'better' : 'worse'} than the Nifty 50 over a year`,
      detail: `Gold in dollars moved ${formatPercent(gold.year)} and the Nifty 50 ${formatPercent(nifty.year)}. People often hold gold when they are unsure about shares or money, though the two can also rise together.`,
    };
  },

  crypto(rows) {
    const coin = rows.find((r) => r.symbol === 'BTC');
    const place = coin?.price && placeInYear(coin.candles, coin.price);
    if (!place) return null;
    const off = (1 - coin.price / place.high) * 100;
    return {
      title: off < 2 ? 'Bitcoin is close to its highest in a year' : `Bitcoin is ${formatNumber(off, 0)}% below its highest in a year`,
      detail: `Its year ran from ₹${formatNumber(place.low, 0)} to ₹${formatNumber(place.high, 0)}, a top ${formatNumber(place.high / place.low, 1)} times the bottom.`,
    };
  },

  curve(rows, now = Date.now()) {
    const at = (symbol) => rows.find((r) => r.symbol === symbol);
    const [two, ten] = [at('US2Y'), at('US10Y')];
    if (!two?.price || !ten?.price) return null;
    const gap = ten.price - two.price;
    const [oldTwo, oldTen] = [valueBefore(two.candles, 365, now), valueBefore(ten.candles, 365, now)];
    const then = oldTwo !== null && oldTen !== null ? oldTen - oldTwo : null;
    const inverted = gap < 0;
    return {
      title: inverted ? 'Short US bonds pay more than long ones' : `Long US bonds pay ${formatMove(gap, 'yield', false)} more than short ones`,
      detail: `That compares 10-year bonds with 2-year ones${then === null ? '' : `. A year ago the gap was ${formatMove(then, 'yield', then < 0)}`}. `
        + (inverted ? 'This is unusual. It has come before several US recessions, and has also been a false alarm.'
          : 'Paying more for a longer wait is the normal shape.'),
    };
  },

  borrowing(rows) {
    const ten = rows.find((r) => r.symbol === 'US10Y');
    if (ten?.quarter == null || Math.abs(ten.quarter) < 0.15) return null;
    const up = ten.quarter > 0;
    return {
      title: `US long-term borrowing costs ${up ? 'rose' : 'fell'} in three months`,
      detail: `The 10-year yield ${up ? 'rose' : 'fell'} ${formatMove(Math.abs(ten.quarter), 'yield', false)} to ${formatNumber(ten.price)}%. `
        + `When it ${up ? 'rises, bonds already issued lose value and money tends to move away from riskier markets' : 'falls, bonds already issued gain value and borrowing tends to get cheaper'}.`,
    };
  },
};

const last = (series) => series?.points[series.points.length - 1];

/** What one economic series shows, from its `[day, value]` points, oldest first. */
export function readSeries({ id, unit, period, points }) {
  if (points.length < 3) return null;
  const values = points.map(([, value]) => value);
  const now = values[values.length - 1];
  const before = values[values.length - 2];
  const text = (value) => (unit === '%' ? `${formatNumber(value, 1)}%` : formatNumber(unit === 'thousand' ? value * 1000 : value, 0, false));
  const earlier = values.slice(0, -1);
  const [low, high] = [Math.min(...earlier), Math.max(...earlier)];
  const mean = earlier.reduce((sum, value) => sum + value, 0) / earlier.length;
  const size = high - low;
  const months = Math.round((time(points[points.length - 1][0]) - time(points[0][0])) / (30.4 * DAY));
  const span = period === 'day' ? `the past ${months} months` : `the last ${values.length} ${period}s`;
  const place = now > high ? `The highest of ${span}`
    : now < low ? `The lowest of ${span}`
      : !size || Math.abs(now - mean) < size * 0.1 ? 'Close to its recent average'
        : `${now > mean ? 'Above' : 'Below'} its recent average of ${text(mean)}`;
  let run = 1;
  const way = Math.sign(now - before);
  for (let i = values.length - 2; period !== 'day' && way && i > 0 && Math.sign(values[i] - values[i - 1]) === way; i--) run++;
  const trend = way && run >= 3 ? `, after ${run} ${way > 0 ? 'rises' : 'falls'} in a row` : '';
  return { text: `${place}${trend}.`, mean, means: MEANINGS[id] ?? null };
}

const MEANINGS = {
  IN_GROWTH: 'How much more India produced than the year before, with rising prices taken out.',
  IN_INFLATION: 'How much faster prices rose for households in India. The Reserve Bank aims for about 4%.',
  US_GROWTH: 'How much more the United States produced than the year before, with rising prices taken out.',
  US_INFLATION: 'How much prices rose for US households. The Federal Reserve aims for about 2%, on a similar measure.',
  US_UNEMPLOYMENT: 'The share of people who want a job and don’t have one.',
  US_JOBS: 'Jobs added or lost in one month. First figures are often corrected later.',
  US_RATE: 'What US banks charge each other for one night. Most other borrowing costs follow it.',
  T10Y2Y: 'Above zero is normal. Below zero means lenders expect lower rates ahead.',
  INDPRO: 'What factories, mines and power plants produced, against a year earlier.',
  RSAFS: 'What shops and restaurants sold, against a year earlier. Rising prices are included.',
  M2SL: 'Cash and bank deposits in the economy, against a year earlier.',
  HOUST: 'Homes that builders started. It reacts early when borrowing costs change.',
  ICSA: 'People who asked for unemployment pay for the first time. It is one of the quickest signs of a change.',
};

/** What the economic figures say when read side by side. */
export function readEconomy(series) {
  const at = (id) => series.find((s) => s.id === id);
  const found = [];
  const [rate, prices] = [last(at('US_RATE')), last(at('US_INFLATION'))];
  if (rate && prices) {
    const real = rate[1] - prices[1];
    found.push({
      title: `US interest rates are ${formatNumber(Math.abs(real), 1)} points ${real >= 0 ? 'above' : 'below'} inflation`,
      detail: real >= 0
        ? `The overnight rate is ${formatNumber(rate[1])}% and prices rose ${formatNumber(prices[1], 1)}% in a year. Saving pays a little after inflation, which tends to slow spending.`
        : `The overnight rate is ${formatNumber(rate[1])}% and prices rose ${formatNumber(prices[1], 1)}% in a year. Cash loses value after inflation, which tends to push people to spend or invest.`,
    });
  }
  const [jobs, idle] = [at('US_JOBS'), at('US_UNEMPLOYMENT')];
  if (jobs && jobs.points.length >= 4) {
    const recent = jobs.points.slice(-3).map(([, value]) => value);
    const average = recent.reduce((sum, value) => sum + value, 0) / recent.length;
    const rate = last(idle);
    found.push({
      title: `US employers ${average >= 0 ? 'added' : 'cut'} about ${formatNumber(Math.abs(Math.round(average)) * 1000, 0, false)} jobs a month`,
      detail: `That is the average of the last three months, because single months jump around.${rate ? ` Unemployment is ${formatNumber(rate[1], 1)}%.` : ''}`,
    });
  }
  const [growth, other] = [last(at('IN_GROWTH')), last(at('US_GROWTH'))];
  if (growth && other && growth[0] === other[0] && other[1] > 0) {
    found.push({
      title: `India grew ${formatNumber(growth[1], 1)}% and the United States ${formatNumber(other[1], 1)}%`,
      detail: `Both are for ${growth[0].slice(0, 4)}. A smaller economy usually grows faster, so each is best compared with its own past.`,
    });
  }
  const [sales, cost] = [last(at('RSAFS')), prices];
  if (sales && cost) {
    const real = sales[1] - cost[1];
    found.push({
      title: `US shoppers are buying ${Math.abs(real) < 0.5 ? 'about as much as' : real > 0 ? 'more than' : 'less than'} a year ago`,
      detail: `Shop sales rose ${formatNumber(sales[1], 1)}% while prices rose ${formatNumber(cost[1], 1)}%, so ${Math.abs(real) < 0.5 ? 'most of the rise is higher prices' : real > 0 ? 'not all of the rise is higher prices' : 'sales didn’t keep up with prices'}.`,
    });
  }
  return found;
}
