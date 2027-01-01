import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { detailName, instrumentKey, segmentText, type Instrument, type Kind } from 'stockisticated-core';
import { backend } from '../data/store';

const PILLS: [Kind | null, string][] = [
  [null, 'All'], ['stocks', 'Stocks'], ['funds', 'Funds'], ['crypto', 'Crypto'],
  ['commodities', 'Commodities'], ['fno', 'F&O'], ['bonds', 'Bonds'], ['currencies', 'Currencies'],
];

export function Search({ onPick }: { onPick: (instrument: Instrument) => void }) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [found, setFound] = useState<Instrument[] | string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
        event.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener('keydown', focus);
    return () => removeEventListener('keydown', focus);
  }, []);

  useEffect(() => {
    setActive(0);
    if (!query.trim()) return setFound(null);
    let current = true;
    const timer = setTimeout(() => {
      backend.search(query.trim(), kind).then(
        (list) => current && setFound(list),
        (error) => current && setFound(String(error)),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, kind]);

  const list = Array.isArray(found) ? found : [];
  const pick = (instrument: Instrument) => {
    onPick(instrument);
    setQuery('');
    input.current?.blur();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') setActive((a) => Math.min(a + 1, list.length - 1));
    else if (event.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (event.key === 'Enter' && list[active]) pick(list[active]);
    else if (event.key === 'Escape') setQuery('');
    else return;
    event.preventDefault();
  };

  return (
    <div className="search">
      <input
        ref={input} id="search" type="search" role="combobox" autoComplete="off" spellCheck={false}
        placeholder="Search shares, funds, coins, gold" aria-label="Search" aria-expanded={found !== null}
        aria-controls="found" aria-activedescendant={list[active] && `found-${active}`}
        value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey}
      />
      {found !== null && (
        <div className="found">
          <div className="pills" role="group" aria-label="Show only">
            {PILLS.map(([id, label]) => (
              <button key={label} aria-pressed={kind === id} onMouseDown={(e) => e.preventDefault()} onClick={() => setKind(id)}>{label}</button>
            ))}
          </div>
          <ul id="found" role="listbox">
            {typeof found === 'string' && <li className="note">{found}</li>}
            {Array.isArray(found) && !found.length && <li className="note">Nothing matches “{query}”{kind && ' here'}</li>}
            {list.map((instrument, i) => (
              <li
                key={instrumentKey(instrument)} id={`found-${i}`} role="option" aria-selected={i === active}
                onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(instrument); }}
              >
                <b>{instrument.symbol}</b>
                <span>{detailName(instrument)}</span>
                <small>{segmentText[instrument.segment]}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
