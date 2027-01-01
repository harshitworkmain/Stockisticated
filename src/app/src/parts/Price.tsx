import {
  changeOf, errorText, formatMove, formatPrice, freshnessText, whenText, type Quote, type Segment,
} from 'stockisticated-core';
import type { Reading } from '../data/backend';
import { Digits } from './Digits';

export function Change({ quote, segment }: { quote: Quote | null | undefined; segment: Segment }) {
  const change = changeOf(quote, segment);
  if (change === null) return <span className="quiet">–</span>;
  const tone = Math.abs(change) < 0.005 ? '' : change < 0 ? 'down' : 'up';
  return <Digits text={formatMove(change, segment)} tone={tone} />;
}

export function Price({ quote, segment }: { quote: Quote | null | undefined; segment: Segment }) {
  return <Digits text={quote ? formatPrice(quote.price, quote.currency, segment) : '–'} />;
}

/** Says how old a price is, or why there is none. */
export function Status({ reading, long = false, brief = false }: { reading: Reading | null; long?: boolean; brief?: boolean }) {
  if (!reading) return <span className="status">Loading</span>;
  const { quote, error, freshness } = reading;
  if (error && !quote) return <span className="status problem">{errorText[error]}</span>;
  if (!quote || !freshness) return null;
  const state = freshnessText[freshness];
  return (
    <span className={`status ${freshness}`} title={error ? errorText[error] : state}>
      {brief || (!long && (freshness === 'live' || freshness === 'latest')) ? whenText(quote) : `${state}, ${whenText(quote)}`}
      {error && long && <>. {errorText[error]}</>}
    </span>
  );
}
