import { useState } from 'react';
import {
  displayName, formatMove, formatNumber, instrumentKey, markets, readEconomy, readings, sources, together, valueBefore,
  type Instrument, type MarketRow, type Span,
} from 'stockisticated-core';
import { backend, useFollow, useInstrument, useRows, useStore } from '../data/store';
import { MoveBars, SPANS, SpanPicker, TogetherBars } from '../parts/Bars';
import { Economy, useEconomy } from '../parts/Economy';
import { Findings } from '../parts/Findings';
import { Places } from '../parts/Places';
import { Plot, type Line } from '../parts/Plot';
import { Change, Price, Status } from '../parts/Price';
import { Spark } from '../parts/Spark';
import { Title } from '../parts/Words';

const ALL = markets.flatMap((group) => group.instruments);
const PAGES = [['overview', 'Overview'], ['stocks', 'Share markets'], ['money', 'Money and commodities'], ['bonds', 'Bonds'], ['economy', 'Economy']] as const;
type Page = (typeof PAGES)[number][0];

const MAIN = ['NIFTY', 'NIFTY MIDCAP 100', 'S&P 500', 'US TECH 100', 'FTSE 100', 'DAX', 'NIKKEI 225', 'HANG SENG', 'XAU', 'BRENT', 'USD', 'BTC'];
const COMPARED = [['NIFTY', 'Nifty 50'], ['S&P 500', 'S&P 500'], ['XAU', 'Gold'], ['BRENT', 'Brent oil'], ['BTC', 'Bitcoin']] as const;
const LINKED = ['S&P 500', 'US TECH 100', 'FTSE 100', 'DAX', 'NIKKEI 225', 'HANG SENG', 'XAU', 'BRENT', 'USD', 'BTC'];

export function Markets({ onOpen }: { onOpen: (instrument: Instrument) => void }) {
  useFollow(ALL);
  const rows = useRows(ALL);
  const economy = useEconomy();
  const [page, setPage] = useState<Page>('overview');
  const of = (group: string) => {
    const wanted = new Set(markets.find((g) => g.name === group)!.instruments.map((i) => i.symbol));
    return rows.filter((row) => wanted.has(row.symbol));
  };
  const at = (symbol: string) => rows.find((row) => row.symbol === symbol)!;
  const list = (...groups: string[]) => groups.map((group) => <Group key={group} name={group} onOpen={onOpen} />);
  const world = of('World').filter((row) => row.symbol !== 'DOW FUTURES');

  return (
    <>
      <Title>Markets</Title>
      <div className="pages" role="group" aria-label="Part of the page">
        {PAGES.map(([id, label]) => <button key={id} aria-pressed={page === id} onClick={() => setPage(id)}>{label}</button>)}
      </div>

      {page === 'overview' && (
        <>
          <Findings items={[
            readings.world(world), readings.sectors(of('Indian sectors')), readings.swings(at('INDIA VIX')), readings.rupee(of('Currencies')),
            readings.borrowing(of('Government bond yields')), readings.oil(at('BRENT')), readEconomy(economy.known)[0] ?? null,
          ].filter((item) => item !== null).slice(0, 6)} />
          <Moves title="How far each market has moved" rows={MAIN.map(at)} start="month" />
          <Compare rows={rows} />
        </>
      )}

      {page === 'stocks' && (
        <>
          <Findings items={[
            readings.sectors(of('Indian sectors'), 'quarter', 'over three months'), readings.swings(at('INDIA VIX')),
            readings.sizes(at('NIFTY'), at('NIFTY SMLCAP 100')), readings.world(world),
          ]} />
          <Moves title="Indian sectors" rows={of('Indian sectors')} start="month" label="name" />
          <section>
            <h3>Where each index sits in its year</h3>
            <p className="quiet">The dot is today’s level, between the year’s lowest and highest.</p>
            <Places rows={[...of('India').filter((row) => row.symbol !== 'GIFT NIFTY'), ...of('Indian company sizes').slice(0, 2), ...world]} />
          </section>
          <Linked rows={rows} />
          {list('India', 'World', 'Indian sectors', 'Indian company sizes')}
        </>
      )}

      {page === 'money' && (
        <>
          <Findings items={[
            readings.rupee(of('Currencies')), readings.oil(at('BRENT')), readings.gold(at('XAU'), at('NIFTY')), readings.crypto(of('Crypto')),
          ]} />
          <Moves title="What each currency costs in rupees" note="A bar to the right means the rupee lost value against it." rows={of('Currencies')} start="quarter" label="name" />
          <Moves title="Commodities and crypto" rows={[...of('Commodities'), ...of('Crypto')]} start="quarter" label="name" />
          <section>
            <h3>Where each price sits in its year</h3>
            <Places rows={[...of('Commodities'), ...of('Crypto')]} currency={(row) => (row.segment === 'crypto' ? 'INR' : 'USD')} />
          </section>
          {list('Commodities', 'Currencies', 'Crypto')}
          <p className="quiet">Currency rates and silver come out once a day. Gold’s change is measured from the previous day’s central bank rate.</p>
        </>
      )}

      {page === 'bonds' && (
        <>
          <Findings items={[readings.curve(rows), readings.borrowing(rows)]} />
          <section className="pair">
            <Curve title="United States" symbols={[['US3M', 0.25], ['US2Y', 2], ['US5Y', 5], ['US10Y', 10], ['US30Y', 30]]} at={at} />
            <Curve title="Euro area, top-rated" symbols={[['EU2Y', 2], ['EU5Y', 5], ['EU10Y', 10], ['EU30Y', 30]]} at={at} />
          </section>
          <p className="quiet">A yield is what a bond pays a year at today’s price. Each line runs from short loans to long ones.</p>
          {list('Government bond yields')}
        </>
      )}

      {page === 'economy' && <Economy {...economy} />}
      {page !== 'economy' && <Credits />}
    </>
  );
}

function Credits() {
  const { readings: read } = useStore();
  const credits = new Map(
    ALL.flatMap((instrument) => {
      const source = read[instrumentKey(instrument)]?.quote?.source;
      const credit = source && source !== 'angel_one' ? sources[source].credit : null;
      return credit ? [[credit.url, credit.text] as const] : [];
    }),
  );
  return (
    <p className="credits">
      {[...credits].map(([url, text]) => <button key={url} className="link" onClick={() => backend.openUrl(url)}>{text}</button>)}
    </p>
  );
}

function Moves({ title, note, rows, start, label }: { title: string; note?: string; rows: MarketRow[]; start: Span; label?: 'symbol' | 'name' }) {
  const [span, setSpan] = useState(start);
  const words = SPANS.find(([id]) => id === span)![2];
  return (
    <section>
      <div className="title"><h3>{title}, {words}</h3><SpanPicker span={span} onPick={setSpan} /></div>
      {note && <p className="quiet">{note}</p>}
      <MoveBars rows={rows} span={span} label={label} />
    </section>
  );
}

const date = (time: number) => new Date(time).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function Compare({ rows }: { rows: MarketRow[] }) {
  const [shown, setShown] = useState<string[]>(['NIFTY', 'S&P 500', 'XAU']);
  const [days, setDays] = useState(365);
  const now = Date.now();
  const lines = COMPARED.flatMap(([symbol, name], i): Line[] => {
    const row = rows.find((r) => r.symbol === symbol)!;
    const from = now - days * 86_400_000;
    const points = row.candles.map((c) => ({ x: Date.parse(c.date), y: c.close })).filter((p) => p.x >= from);
    if (!shown.includes(symbol) || points.length < 2) return [];
    return [{ name, tone: i + 1, points: points.map((p) => ({ x: p.x, y: (p.y / points[0].y) * 100 })) }];
  });
  const toggle = (symbol: string) => setShown(shown.includes(symbol) ? shown.filter((s) => s !== symbol) : [...shown, symbol]);
  return (
    <section>
      <div className="title">
        <h3>What ₹100 or $100 would have become</h3>
        <span className="ranges">
          {([[92, '3M'], [183, '6M'], [365, '1Y']] as const).map(([span, label]) => <button key={span} aria-pressed={days === span} onClick={() => setDays(span)}>{label}</button>)}
        </span>
      </div>
      <p className="quiet">Every line starts at 100, each in its own currency. Costs, tax and dividends are left out, and the past doesn’t say what comes next.</p>
      <div className="choices">
        {COMPARED.map(([symbol, name], i) => (
          <button key={symbol} aria-pressed={shown.includes(symbol)} onClick={() => toggle(symbol)}><i className={`tone${i + 1}`} />{name}</button>
        ))}
      </div>
      {lines.length ? (
        <Plot lines={lines} label={date} value={(y) => formatNumber(y, 0)} describe={lines.map((l) => `${l.name} went from 100 to ${formatNumber(l.points.at(-1)!.y, 0)}`).join(', ')} />
      ) : <p className="quiet">{shown.length ? 'Loading' : 'Choose at least one.'}</p>}
    </section>
  );
}

function Linked({ rows }: { rows: MarketRow[] }) {
  const nifty = rows.find((row) => row.symbol === 'NIFTY')!;
  const linked = LINKED.flatMap((symbol) => {
    const row = rows.find((r) => r.symbol === symbol)!;
    const value = together(nifty.candles, row.candles);
    return value === null ? [] : [{ name: row.segment === 'world_index' ? row.symbol : row.name, value }];
  });
  return linked.length > 0 && (
    <section>
      <h3>What has moved with the Nifty 50</h3>
      <p className="quiet">From weekly changes over the past year. Bars to the right rose and fell with it, bars to the left did the opposite. Moving together doesn’t mean one causes the other.</p>
      <TogetherBars rows={linked} />
    </section>
  );
}

function Curve({ title, symbols, at }: { title: string; symbols: [string, number][]; at: (symbol: string) => MarketRow }) {
  const long = (years: number) => (years < 1 ? `${years * 12} mo` : `${years} yr`);
  const line = (name: string, tone: number, read: (row: MarketRow) => number | null, soft = false): Line[] => {
    const points = symbols.flatMap(([symbol], x) => {
      const y = read(at(symbol));
      return y === null ? [] : [{ x, y }];
    });
    return points.length === symbols.length ? [{ name, tone, points, soft }] : [];
  };
  const lines = [
    ...line('Now', 1, (row) => row.price),
    ...line('3 months ago', 2, (row) => valueBefore(row.candles, 91), true),
    ...line('A year ago', 3, (row) => valueBefore(row.candles, 364), true),
  ];
  return (
    <div>
      <h3>{title}</h3>
      {lines.length ? (
        <Plot
          dots height={240} lines={lines} ticks={symbols.map((_, i) => i)} label={(x) => long(symbols[x][1])} value={(y) => `${formatNumber(y)}%`}
          describe={lines.map((l) => `${l.name}: ${l.points.map((p) => `${long(symbols[p.x][1])} ${formatNumber(p.y)}%`).join(', ')}`).join('. ')}
        />
      ) : <p className="quiet">Loading</p>}
      <table className="small">
        <thead><tr><th>Length</th><th className="right">Now</th><th className="right">Over 3 months</th><th className="right">Over a year</th></tr></thead>
        <tbody>
          {symbols.map(([symbol, years]) => {
            const row = at(symbol);
            const move = (value: number | null) => (value === null ? '–' : formatMove(value, 'yield'));
            return <tr key={symbol}><td>{long(years)}</td><td className="right">{row.price === null ? '–' : `${formatNumber(row.price)}%`}</td><td className="right">{move(row.quarter)}</td><td className="right">{move(row.year)}</td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}

function Group({ name, onOpen }: { name: string; onOpen: (instrument: Instrument) => void }) {
  return (
    <section>
      <h3>{name}</h3>
      <ul className="market">
        {markets.find((group) => group.name === name)!.instruments.map((instrument) => (
          <Item key={instrumentKey(instrument)} instrument={instrument} onOpen={() => onOpen(instrument)} />
        ))}
      </ul>
    </section>
  );
}

function Item({ instrument, onOpen }: { instrument: Instrument; onOpen: () => void }) {
  const { reading, past } = useInstrument(instrument);
  return (
    <li>
      <button onClick={onOpen}>
        <span className="name"><b>{instrument.symbol}</b><small>{displayName(instrument)}</small></span>
        <Spark candles={past && 'candles' in past ? past.candles : []} />
        <span className="right">
          <Price quote={reading?.quote} segment={instrument.segment} />
          <span className="line"><Status brief reading={reading} /> <Change quote={reading?.quote} segment={instrument.segment} /></span>
        </span>
      </button>
    </li>
  );
}
