import { useEffect, useState } from 'react';
import { formatNumber, readEconomy, readSeries, type EconomicSeries } from 'stockisticated-core';
import { fetchEconomy, type Economy as Figures } from '../data/server';
import { backend } from '../data/store';
import { Findings } from './Findings';

const show = (value: number, unit: EconomicSeries['unit']) =>
  unit === '%' ? `${formatNumber(value, value % 1 && (value * 10) % 1 ? 2 : 1)}%` : formatNumber(unit === 'thousand' ? value * 1000 : value, 0, false);

const PERIOD: Record<EconomicSeries['period'], Intl.DateTimeFormatOptions> = {
  year: { year: 'numeric' },
  month: { month: 'short', year: 'numeric' },
  day: { day: 'numeric', month: 'short' },
};
const when = (day: string, period: EconomicSeries['period']) => new Date(day).toLocaleDateString('en-IN', { ...PERIOD[period], timeZone: 'UTC' });

const GROUPS: [string, string[]][] = [
  ['India', ['IN_GROWTH', 'IN_INFLATION']],
  ['United States, prices and growth', ['US_INFLATION', 'US_GROWTH', 'RSAFS', 'INDPRO']],
  ['United States, work', ['US_UNEMPLOYMENT', 'US_JOBS', 'ICSA']],
  ['United States, money and homes', ['US_RATE', 'T10Y2Y', 'M2SL', 'HOUST']],
];

type State = Figures | string | null;

export function useEconomy() {
  const [economy, setEconomy] = useState<State>(null);
  const [fred, setFred] = useState<State>(null);
  useEffect(() => {
    void fetchEconomy('economy').then(setEconomy, (error) => setEconomy(String(error)));
    void fetchEconomy('fred').then(setFred, (error) => setFred(String(error)));
  }, []);
  const known = [economy, fred].flatMap((part) => (part && typeof part === 'object' ? part.series : []));
  return { economy, fred, known };
}

export function Economy({ economy, fred, known }: ReturnType<typeof useEconomy>) {
  return (
    <>
      <Findings items={readEconomy(known)} />
      {[economy, fred].map((part) => typeof part === 'string' && <p key={part} className="problem">{part}</p>)}
      {!economy && <p className="quiet">Loading</p>}
      {economy && typeof economy === 'object' && !economy.series.length && <p className="quiet">The server hasn’t read these figures yet.</p>}
      {GROUPS.map(([name, ids]) => {
        const shown = ids.flatMap((id) => known.find((series) => series.id === id) ?? []);
        return shown.length > 0 && (
          <section key={name}>
            <h3>{name}</h3>
            <ul className="figures-grid">{shown.map((series) => <Figure key={series.id} series={series} />)}</ul>
          </section>
        );
      })}
      <div className="credits quiet">
        {([economy, fred] as const).map((part, i) => part && typeof part === 'object' && part.credits.map(({ text, url }) => (
          <span key={url}>{text} <button className="link" onClick={() => backend.openUrl(url)}>{i ? 'Terms of Use' : 'Source'}</button></span>
        )))}
      </div>
    </>
  );
}

function Figure({ series }: { series: EconomicSeries }) {
  const { name, unit, period, points } = series;
  const [spot, setSpot] = useState<number | null>(null);
  const at = spot ?? points.length - 1;
  const [day, value] = points[at];
  const before = points[at - 1];
  const reading = readSeries(series);
  const values = points.map(([, v]) => v);
  // Bars start at zero, so their lengths can be compared. A narrow band far from zero would look flat, so it is a line.
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const bars = low <= 0 || (high - low) / high > 0.25;
  const [floor, top] = bars ? [Math.min(0, low), Math.max(0, high)] : [low, high];
  const y = (v: number) => 4 + (1 - (v - floor) / (top - floor || 1)) * 56;
  const step = 100 / points.length;
  return (
    <li>
      <h4>{name.replace(/^(India|United States), ./, (start) => start.at(-1)!.toUpperCase())}</h4>
      <p className="number hero">{show(value, unit)}</p>
      <small>{when(day, period)}{before && `, was ${show(before[1], unit)}`}</small>
      <svg viewBox="0 0 100 64" preserveAspectRatio="none" role="img" aria-label={`${name}, ${points.map(([d, v]) => `${when(d, period)} ${show(v, unit)}`).join(', ')}`} onPointerLeave={() => setSpot(null)}>
        {bars ? points.map(([d, v], i) => (
          <rect key={d} className={i === at ? 'now' : ''} x={i * step + step * 0.15} width={step * 0.7} y={Math.min(y(v), y(0))} height={Math.max(0.8, Math.abs(y(v) - y(0)))} />
        )) : <polyline points={points.map(([, v], i) => `${(i + 0.5) * step},${y(v)}`).join(' ')} />}
        {bars && floor < 0 && <line x1="0" x2="100" y1={y(0)} y2={y(0)} />}
        {!bars && <line className="spot" x1={(at + 0.5) * step} x2={(at + 0.5) * step} y1="0" y2="64" />}
        {points.map(([d], i) => <rect key={d} className="hit" x={i * step} width={step} y="0" height="64" onPointerEnter={() => setSpot(i)} />)}
      </svg>
      {reading && <p>{reading.text}</p>}
      {reading?.means && <p className="quiet">{reading.means}</p>}
    </li>
  );
}
