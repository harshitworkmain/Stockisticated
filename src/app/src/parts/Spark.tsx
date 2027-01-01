import type { Candle } from 'stockisticated-core';

const WIDTH = 96;
const HEIGHT = 32;

export function Spark({ candles }: { candles: Candle[] }) {
  const closes = candles.slice(-64).map((c) => c.close);
  if (closes.length < 2) return <svg width={WIDTH} height={HEIGHT} aria-hidden />;
  const low = Math.min(...closes);
  const span = Math.max(...closes) - low || 1;
  const points = closes.map((close, i) =>
    `${((i / (closes.length - 1)) * WIDTH).toFixed(1)},${(2 + (1 - (close - low) / span) * (HEIGHT - 4)).toFixed(1)}`);
  return (
    <svg className="spark" width={WIDTH} height={HEIGHT} aria-hidden>
      <polyline points={points.join(' ')} />
    </svg>
  );
}
