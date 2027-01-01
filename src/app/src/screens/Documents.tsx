import { useEffect, useState } from 'react';
import { displayName, instrumentKey, type Instrument } from 'stockisticated-core';
import { fetchCompanies, type DocumentKind, type Filing } from '../data/server';
import { useStore } from '../data/store';
import { byCompany, DocumentList, kindText, Official, useDocuments } from '../parts/Documents';
import { Title } from '../parts/Words';

const KINDS = Object.keys(kindText) as DocumentKind[];

export function Documents({ onOpen }: { onOpen: (instrument: Instrument) => void }) {
  const list = useStore().watchlist!;
  const [others, setOthers] = useState<Instrument[]>([]);
  const [kind, setKind] = useState<DocumentKind | null>(null);
  const [words, setWords] = useState('');
  useEffect(() => void fetchCompanies().then(setOthers, () => {}), []);

  const mine = new Set(list.flatMap((i) => [instrumentKey(i), i.isin]));
  const rest = others.filter((i) => !mine.has(i.isin));
  const documents = useDocuments([...list, ...rest]);
  const groups = byCompany(documents, list);
  const more = byCompany(documents, rest);
  const everything = [...groups, ...more].flatMap((g) => g.filings ?? []);
  const unread = groups.filter((g) => !g.filings);

  const sought = words.toLowerCase().split(/\s+/).filter(Boolean);
  const narrowed = kind !== null || sought.length > 0;
  const fits = (name: string) => (filing: Filing) =>
    (!kind || filing.kind === kind) && sought.every((word) => `${name} ${filing.title} ${filing.date}`.toLowerCase().includes(word));
  const section = ({ key, instrument, filings }: (typeof groups)[number]) => {
    const found = filings?.filter(fits(`${displayName(instrument)} ${instrument.symbol}`)) ?? [];
    if (!filings || (narrowed && !found.length)) return null;
    return (
      <section key={key}>
        <div className="title">
          <h3><button className="link" onClick={() => onOpen(instrument)}>{displayName(instrument)}</button></h3>
          <Official instrument={instrument} />
        </div>
        {found.length ? <DocumentList key={`${kind} ${words}`} filings={found} /> : <p className="quiet">Nothing found on its investor page.</p>}
      </section>
    );
  };
  const shown = groups.map(section);
  const extra = more.map(section);

  return (
    <>
      <Title>Documents</Title>
      <p className="lead">Results, reports and announcements from the companies themselves, newest first.</p>
      {everything.length > 0 && (
        <div className="narrow">
          <div className="pages" role="group" aria-label="Kind of document">
            <button aria-pressed={!kind} onClick={() => setKind(null)}>All</button>
            {KINDS.filter((k) => everything.some((f) => f.kind === k)).map((k) => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{kindText[k]}</button>
            ))}
          </div>
          <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find, such as Q2 2026" aria-label="Find a document" />
        </div>
      )}
      {documents.error && <p className="problem" role="alert">{documents.error}</p>}
      {documents.loading && <p className="quiet">Loading</p>}
      {shown}
      {extra.some(Boolean) && <><h2 className="divide">Not in your watchlist</h2>{extra}</>}
      {narrowed && ![...shown, ...extra].some(Boolean) && <p className="quiet">No document fits that.</p>}
      {!documents.loading && !narrowed && unread.length > 0 && (
        <section>
          <h3>Companies we can’t read yet</h3>
          <p className="quiet">Their official filings are one click away.</p>
          <ul className="documents">
            {unread.map(({ key, instrument }) => (
              <li key={key} className="title"><span><b>{instrument.symbol}</b> {displayName(instrument)}</span><Official instrument={instrument} /></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
