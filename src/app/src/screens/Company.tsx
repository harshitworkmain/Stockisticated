import { Fragment } from 'react';
import {
  displayName, errorText, formatMove, formatPrice, GOLD, instrumentKey, segmentText, sources, type ErrorCode, type Instrument,
} from 'stockisticated-core';
import { backend, useFollow, useInstrument, useStore } from '../data/store';
import { Chart } from '../parts/Chart';
import { DocumentList, isCompany, Official, useDocuments } from '../parts/Documents';
import { Change, Price, Status } from '../parts/Price';
import { Title } from '../parts/Words';

export function Company({ instrument, onBack }: { instrument: Instrument; onBack: () => void }) {
  const { watchlist, setWatchlist } = useStore();
  useFollow([instrument]);
  const { reading, past, facts } = useInstrument(instrument);
  const key = instrumentKey(instrument);
  const listed = watchlist!.some((i) => instrumentKey(i) === key);
  const quote = reading?.quote ?? null;
  const source = quote && quote.source !== 'angel_one' ? sources[quote.source] : null;
  const documents = useDocuments([instrument]);
  const filings = documents.of(instrument);
  const candles = past && 'candles' in past ? past.candles : [];
  const missing = past && 'error' in past ? past.error : null;

  const today: [string, number | null][] = quote
    ? [['Open', quote.open], ['Day’s high', quote.high], ['Day’s low', quote.low], [instrument.segment === 'crypto' ? '24 hours ago' : 'Previous close', quote.base]]
    : [];

  return (
    <>
      <button className="link back" onClick={onBack}>← Back</button>
      <div className="title">
        <div>
          <Title>{displayName(instrument)}</Title>
          <p className="quiet">{instrument.symbol}, {segmentText[instrument.segment]}{instrument.segment === GOLD.segment && ', per troy ounce'}</p>
        </div>
        <button
          className={listed ? '' : 'primary'}
          onClick={() => setWatchlist(listed ? watchlist!.filter((i) => instrumentKey(i) !== key) : [...watchlist!, instrument])}
        >
          {listed ? 'Remove from watchlist' : 'Add to watchlist'}
        </button>
      </div>

      <p className="big"><Price segment={instrument.segment} quote={quote} /> <Change quote={quote} segment={instrument.segment} /> <Status reading={reading} long /></p>
      {source?.credit && (
        <p className="quiet">
          <button className="link" onClick={() => backend.openUrl(source.credit!.url)}>{source.credit.text}</button>
        </p>
      )}

      {candles.length > 1 ? (
        <Chart instrument={instrument} candles={candles} currency={quote ? quote.currency : 'INR'} />
      ) : (
        <p className="quiet">
          {!past ? 'Loading price history'
            : missing === 'not_covered' ? 'There’s no free price history for this yet.'
            : missing === 'login_needed' ? errorText.key_needed
            : missing ? errorText[missing as ErrorCode] ?? 'Price history isn’t loading.'
            : 'There isn’t enough price history yet.'}
        </p>
      )}

      {facts?.enough && quote && (
        <section className="columns">
          <div>
            <h3>What stands out</h3>
            {facts.items.length ? facts.items.map((item) => (
              <div key={item.kind} className="fact">
                <h2>{item.title}</h2>
                <p>{item.detail}</p>
              </div>
            )) : <p>Nothing. This is an ordinary day for {displayName(instrument).replace(/\.$/, '')}.</p>}
          </div>
          <dl>
            {today.map(([label, value]) => value !== null && (
              <Fragment key={label}><dt>{label}</dt><dd className="number">{formatPrice(value, quote.currency, instrument.segment)}</dd></Fragment>
            ))}
            {quote.volume !== null && quote.volume > 0 && (
              <><dt>Volume</dt><dd className="number">{quote.volume.toLocaleString(quote.currency === 'USD' ? 'en-US' : 'en-IN')}</dd></>
            )}
            <dt>A usual day’s move</dt>
            <dd className="number">{formatMove(facts.usual!, instrument.segment, false)}</dd>
            <dt>Highest in {facts.span}</dt>
            <dd className="number">{formatPrice(facts.high!, quote.currency, instrument.segment)}</dd>
            <dt>Lowest in {facts.span}</dt>
            <dd className="number">{formatPrice(facts.low!, quote.currency, instrument.segment)}</dd>
          </dl>
        </section>
      )}

      {isCompany(instrument) && (
        <section>
          <div className="title"><h3>Company documents</h3><Official instrument={instrument} /></div>
          {documents.error ? <p className="problem">{documents.error}</p>
            : filings?.length ? <DocumentList filings={filings} first={8} />
            : <p className="quiet">{documents.loading ? 'Loading' : filings ? 'No documents found.' : 'We can’t read this company’s documents yet.'}</p>}
        </section>
      )}
    </>
  );
}
