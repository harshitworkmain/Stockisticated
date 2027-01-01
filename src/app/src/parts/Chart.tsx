import { useEffect, useRef, useState } from 'react';
import { formatMove, formatPrice, moveBetween, type Candle, type Currency, type Instrument, type Minute } from 'stockisticated-core';
import { backend } from '../data/store';

const HEIGHT = 280;
const RANGES = [['1D', 0], ['1M', 31], ['3M', 92], ['6M', 183], ['1Y', 366]] as const;

const REFRESH = 60_000;

const clock = (time: number) => new Date(time).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const day = (date: number) =>
  new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function Chart({ candles, currency, instrument }: {
  candles: Candle[]; currency: Currency | null; instrument: Instrument;
}) {
  const [days, setDays] = useState<number>(183);
  const { segment } = instrument;
  const byMinute = !!(instrument.ids.upstox ?? instrument.ids.alpaca);
  const [minutes, setMinutes] = useState<Minute[] | string | null>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (days) return;
    const read = () => backend.minutes(instrument).then(setMinutes, () => setMinutes((old) => (Array.isArray(old) ? old : 'Today’s prices aren’t loading right now.')));
    void read();
    const timer = setInterval(read, REFRESH);
    return () => clearInterval(timer);
  }, [days, instrument]);

  const past = candles.map((c) => ({ time: Date.parse(c.date), close: c.close }));
  const today = Array.isArray(minutes) && minutes.length > 1 ? minutes : null;
  const single = !days && today !== null;
  const all = single ? today : past;
  const end = all.at(-1)!.time;
  const shown = days ? all.filter((c) => c.time > end - days * 86_400_000) : all;
  const closes = shown.map((c) => c.close);
  const low = Math.min(...closes);
  const high = Math.max(...closes);
  const start = shown[0].time;
  const right = Math.max(0, width - 76);
  const label = single ? clock : day;
  const x = (c: Minute) => ((c.time - start) / (end - start || 1)) * right;
  const y = (value: number) => 16 + (1 - (value - low) / (high - low || 1)) * (HEIGHT - 48);
  const line = shown.map((c, i) => `${i ? 'L' : 'M'}${x(c).toFixed(1)} ${y(c.close).toFixed(1)}`).join('');
  const point = hover === null ? null : shown[Math.min(hover, shown.length - 1)];
  const change = moveBetween(closes[0], point?.close ?? closes.at(-1)!, segment);
  const waiting = !days && !today ? (typeof minutes === 'string' ? minutes : minutes ? 'There are no prices for today yet.' : 'Loading today’s prices') : null;

  const move = (clientX: number) => {
    const at = clientX - box.current!.getBoundingClientRect().left;
    let best = 0;
    shown.forEach((c, i) => {
      if (Math.abs(x(c) - at) < Math.abs(x(shown[best]) - at)) best = i;
    });
    setHover(best);
  };

  return (
    <figure className="chart">
      <figcaption>
        <span hidden={waiting !== null}>
          {point ? (
            <><b className="number">{formatPrice(point.close, currency, segment)}</b> {single ? 'at' : 'on'} {label(point.time)}, </>
          ) : null}
          <span className={`number ${change < 0 ? 'down' : 'up'}`}>{formatMove(change, segment)}</span> since {label(start)}
        </span>
        <span className="ranges">
          {RANGES.filter(([, span]) => span || byMinute).map(([label, span]) => (
            <button key={label} aria-pressed={days === span} onClick={() => setDays(span)}>{label}</button>
          ))}
        </span>
      </figcaption>
      <div
        ref={box} onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setHover(null)}
        role="img" aria-label={`Prices from ${label(start)} to ${label(end)}, between ${formatPrice(low, currency, segment)} and ${formatPrice(high, currency, segment)}`}
      >
        {waiting && <p className="quiet" style={{ height: HEIGHT }}>{waiting}</p>}
        {!waiting && width > 0 && (
          <svg width={width} height={HEIGHT}>
            {[high, low].map((value) => (
              <g key={value}>
                <line className="grid" x1="0" x2={right} y1={y(value)} y2={y(value)} />
                <text x={width} y={y(value) + 4} textAnchor="end">{formatPrice(value, currency, segment)}</text>
              </g>
            ))}
            <path className="area" d={`${line}L${right} ${HEIGHT - 24}L0 ${HEIGHT - 24}Z`} />
            <path className="line" d={line} />
            {point && (
              <>
                <line className="cross" x1={x(point)} x2={x(point)} y1="8" y2={HEIGHT - 24} />
                <circle cx={x(point)} cy={y(point.close)} r="4.5" />
              </>
            )}
            <text x="0" y={HEIGHT - 6}>{label(start)}</text>
            <text x={right} y={HEIGHT - 6} textAnchor="end">{label(end)}</text>
          </svg>
        )}
      </div>
    </figure>
  );
}
