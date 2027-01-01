import { changeOf, formatMove, formatPercent, formatPrice, moveBetween } from './format.js';

const MIN_DAYS = 30;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Compares a price with the instrument's own last year. `candles` are daily, oldest first.
 * Returns facts only: nothing here says what to do about them.
 */
export function signals(quote, candles, { today, segment, closed = false } = {}) {
  const past = candles.filter((c) => c.date < today);
  if (!quote || past.length < MIN_DAYS) return { enough: false, items: [] };

  const items = [];
  const add = (kind, weight, title, detail) => items.push({ kind, weight, title, detail });
  const money = (value) => formatPrice(value, quote.currency, segment);

  const moves = past.slice(-61).map((c, i, all) => (i ? Math.abs(moveBetween(all[i - 1].close, c.close, segment)) : null)).slice(1);
  const usual = median(moves);
  const change = changeOf(quote, segment);
  const ratio = change !== null && usual > 0 ? Math.abs(change) / usual : null;

  if (ratio !== null && ratio >= 2) {
    add(
      'move', ratio,
      `${change < 0 ? 'Fell' : 'Rose'} ${formatMove(Math.abs(change), segment, false)}, about ${ratio.toFixed(1)} times its usual day`,
      `Over the last ${moves.length} trading days it typically moved ${formatMove(usual, segment, false)} a day, up or down.`,
    );
  }

  const highs = past.map((c) => c.high ?? c.close);
  const lows = past.map((c) => c.low ?? c.close);
  const high = Math.max(...highs);
  const low = Math.min(...lows);
  const span = past.length >= 230 ? 'a year' : `${past.length} trading days`;
  if (quote.price > high) {
    add('high', 3, `Highest in ${span}`, `The earlier high was ${money(high)}.`);
  } else if (quote.price < low) {
    add('low', 3, `Lowest in ${span}`, `The earlier low was ${money(low)}.`);
  }

  if (quote.open && quote.base) {
    const gap = (quote.open / quote.base - 1) * 100;
    if (Math.abs(gap) >= Math.max(1, usual * 1.5)) {
      add(
        'gap', 1.5,
        `Opened ${formatPercent(Math.abs(gap), false)} ${gap < 0 ? 'lower' : 'higher'} than the last close`,
        'A gap like this usually means news or orders arrived while the market was closed.',
      );
    }
  }

  const volumes = past.slice(-20).map((c) => c.volume).filter((v) => v > 0);
  if (closed && quote.volume && volumes.length === 20) {
    const times = quote.volume / median(volumes);
    if (times >= 2) {
      add(
        'volume', times,
        `${times.toFixed(1)} times its usual trading volume`,
        'More of it changed hands than usual, so more people were involved in the move.',
      );
    }
  }

  if (change) {
    const closes = [...past.map((c) => c.close), quote.price];
    let days = 0;
    for (let i = closes.length - 1; i > 0; i--) {
      if (Math.sign(closes[i] - closes[i - 1]) !== Math.sign(change)) break;
      days++;
    }
    if (days >= 5) {
      add('streak', days / 3, `${change < 0 ? 'Down' : 'Up'} ${days} days in a row`, 'Runs like this happen by chance too, so look for a reason before reading into it.');
    }
  }

  items.sort((a, b) => b.weight - a.weight);
  return { enough: true, items, usual, ratio, change, high, low, span };
}
