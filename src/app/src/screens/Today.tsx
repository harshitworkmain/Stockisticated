import { useEffect, useState } from 'react';
import { detailName, formatMove, instrumentKey, type Instrument, type Signals } from 'stockisticated-core';
import type { Reading } from '../data/backend';
import { compare, useStore } from '../data/store';
import { Chart } from '../parts/Chart';
import { byCompany, DocumentList, isNew, useDocuments } from '../parts/Documents';
import { Change, Price, Status } from '../parts/Price';
import { Ruler } from '../parts/Ruler';
import { Title } from '../parts/Words';

function headline(unusual: number, known: number) {
  if (!known) return 'Reading prices';
  if (!unusual) return 'Nothing unusual in your list';
  return `${unusual} of ${known} did something unusual`;
}

export function Today({ onOpen, onDocuments }: { onOpen: (instrument: Instrument) => void; onDocuments: () => void }) {
  const { watchlist, readings, history, needHistory } = useStore();
  const list = watchlist!;
  const documents = useDocuments(list);
  useEffect(() => list.forEach(needHistory));

  const rows = list.map((instrument) => {
    const key = instrumentKey(instrument);
    const reading = readings[key] ?? null;
    return { key, instrument, reading, facts: compare(instrument, reading?.quote ?? null, history[key] ?? null) };
  });
  const known = rows.filter((r) => r.facts?.enough);
  const unusual = known
    .filter((r) => r.facts!.items.length)
    .sort((a, b) => b.facts!.items[0].weight - a.facts!.items[0].weight);
  const quiet = known.filter((r) => !r.facts!.items.length);
  const unclear = rows.filter((r) => !r.facts?.enough);
  const companies = byCompany(documents, list);
  const owner = new Map(companies.flatMap(({ instrument, filings }) => (filings ?? []).map((f) => [f, instrument.symbol])));
  const filings = [...owner.keys()].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const recent = filings.filter(isNew);

  if (!list.length) {
    return (
      <section className="blank">
        <Title>Your list is empty</Title>
        <p>Search for a company above and add it. You’ll see here when it does something out of the ordinary.</p>
      </section>
    );
  }

  return (
    <>
      <Title>{headline(unusual.length, known.length)}</Title>
      <p className="lead">
        Each move is measured against its own usual day. The shaded middle of each bar is a usual day.
      </p>

      {unusual.map(({ key, instrument, reading, facts }) => (
        <article key={key} className="story">
          <button className="who" onClick={() => onOpen(instrument)}>
            <b>{instrument.symbol}</b>
            <span>{detailName(instrument)}</span>
          </button>
          <div className="what">
            {facts!.items.map((item) => (
              <div key={item.kind}>
                <h2>{item.title}</h2>
                <p>{item.detail}</p>
              </div>
            ))}
          </div>
          <div className="figures">
            <Price segment={instrument.segment} quote={reading?.quote} />
            <Change quote={reading?.quote} segment={instrument.segment} />
            <Ruler facts={facts} segment={instrument.segment} />
            <Status reading={reading} />
          </div>
        </article>
      ))}

      {quiet.length > 0 && (
        <section>
          <h3>An ordinary day</h3>
          <ul className="rows">
            {quiet.map(({ key, ...row }) => <Ordinary key={key} {...row} onOpen={onOpen} />)}
          </ul>
        </section>
      )}

      {unclear.length > 0 && (
        <section>
          <h3>Can’t compare yet</h3>
          <ul className="rows">
            {unclear.map(({ key, instrument, reading }) => (
              <li key={key}>
                <button onClick={() => onOpen(instrument)}>
                  <span className="name"><b>{instrument.symbol}</b> <span>{detailName(instrument)}</span></span>
                  <Status reading={reading} />
                  <Price segment={instrument.segment} quote={reading?.quote} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {companies.length > 0 && (
        <section>
          <div className="title">
            <h3>{recent.length ? 'New documents this week' : 'Latest documents'}</h3>
            <button className="link" onClick={onDocuments}>All documents</button>
          </div>
          {documents.error ? <p className="problem">{documents.error}</p>
            : filings.length ? <DocumentList filings={recent.length ? recent : filings.slice(0, 4)} first={6} company={(filing) => owner.get(filing)!} />
            : <p className="quiet">{documents.loading ? 'Loading' : 'We don’t read the investor pages of the companies in your list yet. Documents links to their official filings.'}</p>}
        </section>
      )}
    </>
  );
}

/** Opens in place, for a first look without leaving the list. */
function Ordinary({ instrument, reading, facts, onOpen }: {
  instrument: Instrument; reading: Reading | null; facts: Signals | null; onOpen: (instrument: Instrument) => void;
}) {
  const { history } = useStore();
  const [open, setOpen] = useState(false);
  const past = history[instrumentKey(instrument)];
  const quote = reading?.quote ?? null;
  return (
    <li className={open ? 'open' : ''}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="name"><b>{instrument.symbol}</b> <span>{detailName(instrument)}</span></span>
        <Ruler facts={facts} segment={instrument.segment} />
        <Change quote={quote} segment={instrument.segment} />
      </button>
      {open && (
        <div className="inside">
          <p>
            <b><Price quote={quote} segment={instrument.segment} /></b> <Status reading={reading} />
            {facts?.usual != null && facts.change != null && (
              <span>
                {' '}On a usual day it moves up to {formatMove(facts.usual, instrument.segment, false)} either way
                {Math.abs(facts.change) > facts.usual ? ', so this is a bit more, but not enough to stand out.' : ', so this is ordinary.'}
              </span>
            )}
          </p>
          {past && 'candles' in past && past.candles.length > 1 && <Chart instrument={instrument} candles={past.candles} currency={quote ? quote.currency : 'INR'} />}
          <button onClick={() => onOpen(instrument)}>Open {instrument.symbol}</button>
        </div>
      )}
    </li>
  );
}
