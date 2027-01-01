import { formatMove, type MarketRow, type Span } from 'stockisticated-core';
import { Digits } from './Digits';

const ROW = 34;

export const SPANS: [Span, string, string][] = [
  ['day', '1D', 'in the latest session'], ['month', '1M', 'over a month'], ['quarter', '3M', 'over three months'], ['year', '1Y', 'over a year'],
];

export function SpanPicker({ span, onPick }: { span: Span; onPick: (span: Span) => void }) {
  return (
    <span className="ranges">
      {SPANS.map(([id, label, words]) => <button key={id} aria-label={words} aria-pressed={span === id} onClick={() => onPick(id)}>{label}</button>)}
    </span>
  );
}

/** Changes side by side, biggest rise first, on one scale that has zero where the two sides meet. */
export function MoveBars({ rows, span, label = 'symbol' }: { rows: MarketRow[]; span: Span; label?: 'symbol' | 'name' }) {
  const known = rows.filter((row) => row[span] !== null).sort((a, b) => b[span]! - a[span]!);
  if (!known.length) return <p className="quiet">Loading</p>;
  const most = Math.max(0, ...known.map((row) => row[span]!));
  const least = Math.min(0, ...known.map((row) => row[span]!));
  const scale = most - least || 1;
  const zero = (-least / scale) * 100;
  return (
    <ul className="bars moving" style={{ height: known.length * ROW }}>
      {rows.filter((row) => row[span] !== null).map((row) => {
        const move = row[span]!;
        const size = (Math.abs(move) / scale) * 100;
        return (
          <li key={row.symbol} style={{ top: known.indexOf(row) * ROW }} title={`${row.name}, ${formatMove(move, row.segment)}`}>
            <span>{row[label]}</span>
            <i><b className={move < 0 ? 'down' : 'up'} style={{ left: `${move < 0 ? zero - size : zero}%`, width: `${size}%` }} /><u style={{ left: `${zero}%` }} /></i>
            <Digits text={formatMove(move, row.segment)} />
          </li>
        );
      })}
    </ul>
  );
}

/** How closely each market's weekly changes have followed another's, from opposite to the same. */
export function TogetherBars({ rows }: { rows: { name: string; value: number }[] }) {
  const words = (value: number) => {
    const size = Math.abs(value);
    if (size < 0.3) return 'No clear link';
    return `${size < 0.6 ? 'Loosely' : 'Closely'} ${value > 0 ? 'together' : 'opposite'}`;
  };
  return (
    <ul className="bars words">
      {[...rows].sort((a, b) => b.value - a.value).map(({ name, value }) => (
        <li key={name} title={`Correlation ${value.toFixed(2)}`}>
          <span>{name}</span>
          <i><b className="plain" style={{ left: `${50 + Math.min(0, value) * 50}%`, width: `${Math.abs(value) * 50}%` }} /><u style={{ left: '50%' }} /></i>
          <span>{words(value)}</span>
        </li>
      ))}
    </ul>
  );
}
