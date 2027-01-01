import { formatPrice, placeInYear, type Currency, type MarketRow } from 'stockisticated-core';

/** Where each price sits between its lowest and highest of the past year. */
export function Places({ rows, currency = () => null }: { rows: MarketRow[]; currency?: (row: MarketRow) => Currency | null }) {
  const known = rows.flatMap((row) => {
    const place = row.price === null ? null : placeInYear(row.candles, row.price);
    return place ? [{ row, place }] : [];
  }).sort((a, b) => b.place.at - a.place.at);
  if (!known.length) return <p className="quiet">Loading</p>;
  return (
    <ul className="places">
      {known.map(({ row, place }) => {
        const money = (value: number) => formatPrice(value, currency(row), row.segment);
        return (
          <li key={row.symbol}>
            <span>{row.symbol}</span>
            <small className="number">{money(place.low)}</small>
            <i title={`${row.name} is at ${money(row.price!)}`}><b style={{ left: `${place.at * 100}%` }} /></i>
            <small className="number">{money(place.high)}</small>
          </li>
        );
      })}
    </ul>
  );
}
