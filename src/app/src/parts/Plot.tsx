import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface Line {
  name: string;
  /** Number of the colour in style.css. */
  tone: number;
  points: { x: number; y: number }[];
  soft?: boolean;
}

const LEFT = 48;
const TOP = 12;
const BOTTOM = 26;

function steps(low: number, high: number) {
  const rough = (high - low) / 4 || 1;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= rough)!;
  const first = Math.floor(low / step) * step;
  const found = [];
  for (let value = first; value < high + step; value += step) found.push(Number(value.toFixed(8)));
  return found;
}

/** Lines on one scale, each named at its end, with every value shown for the spot under the pointer. */
export function Plot({ lines, label, value, ticks, height = 280, dots = false, describe }: {
  lines: Line[]; label: (x: number) => string; value: (y: number) => string; ticks?: number[]; height?: number; dots?: boolean; describe: string;
}) {
  const [width, setWidth] = useState(0);
  const [spot, setSpot] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const xs = [...new Set(lines.flatMap((line) => line.points.map((p) => p.x)))].sort((a, b) => a - b);
  const ys = lines.flatMap((line) => line.points.map((p) => p.y));
  const scale = steps(Math.min(...ys), Math.max(...ys));
  const [low, high] = [scale[0], scale.at(-1)!];
  const names = width > 560 ? 120 : 92;
  const right = Math.max(LEFT + 10, width - names);
  const pad = dots ? 14 : 0;
  const x = (at: number) => LEFT + pad + ((at - xs[0]) / (xs.at(-1)! - xs[0] || 1)) * (right - LEFT - pad * 2);
  const y = (at: number) => TOP + (1 - (at - low) / (high - low || 1)) * (height - TOP - BOTTOM);

  const ends = lines.map((line) => ({ line, at: y(line.points.at(-1)!.y) })).sort((a, b) => a.at - b.at);
  ends.forEach((end, i) => { if (i) end.at = Math.max(end.at, ends[i - 1].at + 17); });
  const over = (ends.at(-1)?.at ?? 0) - (height - BOTTOM);
  if (over > 0) ends.forEach((end) => { end.at -= over; });

  const move = (clientX: number) => {
    const at = clientX - box.current!.getBoundingClientRect().left;
    setSpot(xs.reduce((best, next) => (Math.abs(x(next) - at) < Math.abs(x(best) - at) ? next : best)));
  };
  const near = (line: Line, at: number) => line.points.findLast((p) => p.x <= at) ?? null;
  let tip: ReactNode = null;
  if (spot !== null) {
    const side = x(spot) > width / 2;
    tip = (
      <div className="tip" style={side ? { right: width - x(spot) + 12 } : { left: x(spot) + 12 }}>
        <small>{label(spot)}</small>
        {lines.map((line) => {
          const point = near(line, spot);
          return point && <span key={line.name}><i className={`tone${line.tone}`} />{line.name}<b className="number">{value(point.y)}</b></span>;
        })}
      </div>
    );
  }

  return (
    <div className="plot" ref={box} style={{ height }} role="img" aria-label={describe} onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setSpot(null)}>
      {width > 0 && (
        <svg width={width} height={height}>
          {scale.map((at) => (
            <g key={at}>
              <line className="grid" x1={LEFT} x2={right} y1={y(at)} y2={y(at)} />
              <text x={LEFT - 8} y={y(at) + 4} textAnchor="end">{value(at)}</text>
            </g>
          ))}
          {(ticks ?? [xs[0], xs.at(-1)!]).map((at, i, all) => (
            <text key={at} x={x(at)} y={height - 6} textAnchor={ticks ? 'middle' : i === all.length - 1 ? 'end' : 'start'}>{label(at)}</text>
          ))}
          {spot !== null && <line className="cross" x1={x(spot)} x2={x(spot)} y1={TOP} y2={height - BOTTOM} />}
          {lines.map((line) => (
            <g key={line.name} className={`tone${line.tone}${line.soft ? ' soft' : ''}`}>
              <polyline points={line.points.map((p) => `${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')} />
              {dots && line.points.map((p) => <circle key={p.x} cx={x(p.x)} cy={y(p.y)} r="4" />)}
            </g>
          ))}
          {ends.map(({ line, at }) => <text key={line.name} className="end" x={right + 8} y={at + 4}>{line.name}</text>)}
        </svg>
      )}
      {tip}
    </div>
  );
}
