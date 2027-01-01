import { instrumentKey, type Instrument } from 'stockisticated-core';
import { backend, useInstrument, useStore } from '../data/store';
import { Change, Price, Status } from '../parts/Price';
import { Ruler } from '../parts/Ruler';

/** The tray popup and the desktop widget: the watchlist, small. */
export function Compact({ kind }: { kind: 'popup' | 'widget' }) {
  const { watchlist } = useStore();
  return (
    <div className={`compact ${kind}`}>
      <div className="bar" data-tauri-drag-region>
        <button className="link" onClick={() => backend.openWindow('main')}>Stockisticated</button>
        <button aria-label="Close" onClick={() => backend.hideWindow()}>×</button>
      </div>
      <ul>
        {watchlist?.map((instrument) => <Item key={instrumentKey(instrument)} instrument={instrument} />)}
        {watchlist?.length === 0 && <li className="quiet">Your watchlist is empty</li>}
      </ul>
    </div>
  );
}

function Item({ instrument }: { instrument: Instrument }) {
  const { reading, facts } = useInstrument(instrument);
  return (
    <li>
      <b>{instrument.symbol}</b>
      <Price segment={instrument.segment} quote={reading?.quote} />
      <Status reading={reading} />
      <Change quote={reading?.quote} segment={instrument.segment} />
      <Ruler facts={facts} segment={instrument.segment} />
    </li>
  );
}
