import { detailName, instrumentKey, segmentText, type Instrument } from 'stockisticated-core';
import { useInstrument, useStore } from '../data/store';
import { Change, Price, Status } from '../parts/Price';
import { Ruler } from '../parts/Ruler';
import { Title } from '../parts/Words';

export function Watchlist({ onOpen }: { onOpen: (instrument: Instrument) => void }) {
  const { watchlist, setWatchlist } = useStore();
  const list = watchlist!;
  const move = (from: number, to: number) => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    setWatchlist(next);
  };

  return (
    <>
      <Title>Watchlist</Title>
      {list.length ? (
        <table>
          <thead>
            <tr>
              <th>Name</th><th className="right">Price</th><th className="right">Change</th>
              <th className="wide">Against a usual day</th><th className="wide">Price from</th><th><span className="hidden">Edit</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((instrument, i) => (
              <Row
                key={instrumentKey(instrument)} instrument={instrument} onOpen={() => onOpen(instrument)}
                onUp={i ? () => move(i, i - 1) : undefined}
                onRemove={() => setWatchlist(list.filter((other) => other !== instrument))}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="lead">Search above for a company, a fund, a coin or gold to add it.</p>
      )}
    </>
  );
}

function Row({ instrument, onOpen, onUp, onRemove }: {
  instrument: Instrument; onOpen: () => void; onUp?: () => void; onRemove: () => void;
}) {
  const { reading, facts } = useInstrument(instrument);
  return (
    <tr>
      <td>
        <button className="who" onClick={onOpen}>
          <b>{instrument.symbol}</b>
          <span>{detailName(instrument)}, {segmentText[instrument.segment]}</span>
        </button>
      </td>
      <td className="right"><Price segment={instrument.segment} quote={reading?.quote} /></td>
      <td className="right"><Change quote={reading?.quote} segment={instrument.segment} /></td>
      <td className="wide"><Ruler facts={facts} segment={instrument.segment} /></td>
      <td className="wide"><Status reading={reading} /></td>
      <td className="edit">
        <button disabled={!onUp} onClick={onUp} aria-label={`Move ${instrument.symbol} up`} title="Move up">↑</button>
        <button onClick={onRemove} aria-label={`Remove ${instrument.symbol}`} title="Remove">×</button>
      </td>
    </tr>
  );
}
