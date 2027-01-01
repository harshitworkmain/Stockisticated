import { useEffect, useState } from 'react';
import { displayName, instrumentKey, type Instrument } from 'stockisticated-core';
import { fetchFilings, type DocumentKind, type Filing } from '../data/server';
import { backend } from '../data/store';

const KEEP = 600_000;
const kept = new Map<string, { at: number; filings: Filing[] | null }>();

export interface Documents {
  /** Newest first. Null when this company's documents aren't read. */
  of(instrument: Instrument): Filing[] | null;
  loading: boolean;
  error: string | null;
}

/** The ISIN for companies whose own pages are read, the ticker for US companies. */
const idOf = ({ segment, symbol, isin }: Instrument) => (segment === 'us_equity' ? symbol : /_equity$/.test(segment) ? isin : null);
export const isCompany = (instrument: Instrument) => idOf(instrument) !== null;

export function useDocuments(instruments: Instrument[]): Documents {
  const [, redraw] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const companies = instruments.filter(isCompany);
  const wanted = companies.map(idOf).join();

  useEffect(() => {
    let gone = false;
    const load = async () => {
      const old = companies.filter((i) => Date.now() - (kept.get(idOf(i)!)?.at ?? 0) > KEEP);
      try {
        for (const { ids, covered, filings } of await fetchFilings(
          old.filter((i) => i.segment !== 'us_equity').map((i) => i.isin!),
          old.filter((i) => i.segment === 'us_equity').map((i) => i.symbol),
        )) {
          for (const id of ids) {
            kept.set(id, { at: Date.now(), filings: covered.includes(id) ? filings.filter((f) => (f.isin ?? f.symbol) === id) : null });
          }
        }
        if (!gone) setError(null);
      } catch (e) {
        if (!gone) setError(String(e));
      }
      if (!gone) redraw((n) => n + 1);
    };
    void load();
    const timer = setInterval(load, KEEP);
    return () => {
      gone = true;
      clearInterval(timer);
    };
    // The ids say whether the companies changed.
  }, [wanted]);

  return {
    of: (instrument) => kept.get(idOf(instrument) ?? '')?.filings ?? null,
    loading: !error && companies.some((i) => !kept.has(idOf(i)!)),
    error,
  };
}

export const kindText: Record<DocumentKind, string> = {
  results: 'Results', annual: 'Annual reports', news: 'News', meeting: 'Shareholder meetings', policy: 'Policies', other: 'Other',
};

export const isNew = (filing: Filing) => !filing.backlog && Date.now() - Date.parse(filing.first_seen) < 7 * 86_400_000;

function when({ date, precision }: Filing) {
  if (!date) return 'No date given';
  const options: Intl.DateTimeFormatOptions = precision === 'year' ? { year: 'numeric' }
    : precision === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' };
  return new Date(`${date}T00:00`).toLocaleDateString('en-IN', options);
}

export function DocumentList({ filings, first = 5, company }: { filings: Filing[]; first?: number; company?: (filing: Filing) => string }) {
  const [all, setAll] = useState(false);
  const shown = all ? filings : filings.slice(0, first);
  return (
    <>
      <ul className="documents">
        {shown.map((filing) => (
          <li key={filing.url}>
            <button onClick={() => backend.openUrl(filing.url)}>
              <span>{company && <b>{company(filing)} </b>}{filing.title}{isNew(filing) && <em>New</em>}</span>
              <small>{when(filing)}</small>
            </button>
          </li>
        ))}
      </ul>
      {filings.length > first && (
        <button className="link more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${filings.length}`}</button>
      )}
    </>
  );
}

/** Where the exchange or regulator keeps every filing of a company. */
export function Official({ instrument }: { instrument: Instrument }) {
  const symbol = encodeURIComponent(instrument.symbol.replace('.', '-'));
  const place = instrument.segment === 'us_equity'
    ? ['the SEC', `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${symbol}&owner=exclude`]
    : instrument.segment === 'nse_equity'
      ? ['NSE', `https://www.nseindia.com/companies-listing/corporate-filings-announcements?symbol=${encodeURIComponent(instrument.symbol)}&tabIndex=equity`]
      : null;
  return place && (
    <button className="link" onClick={() => backend.openUrl(place[1])} aria-label={`${displayName(instrument)} on ${place[0]}`}>
      Every filing on {place[0]} ↗
    </button>
  );
}

export const byCompany = (documents: Documents, instruments: Instrument[]) =>
  [...new Map(instruments.filter(isCompany).map((i) => [idOf(i), i])).values()].map((instrument) => ({
    key: instrumentKey(instrument), instrument, filings: documents.of(instrument),
  }));
