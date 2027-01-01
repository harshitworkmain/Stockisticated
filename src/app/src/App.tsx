import { useState } from 'react';
import { instrumentKey, type Instrument } from 'stockisticated-core';
import { backend, useStore } from './data/store';
import icon from '../../../assets/icon.svg';
import { Search } from './parts/Search';
import { Company } from './screens/Company';
import { Documents } from './screens/Documents';
import { Markets } from './screens/Markets';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Watchlist } from './screens/Watchlist';

const TABS = [['today', 'Today'], ['watchlist', 'Watchlist'], ['markets', 'Markets'], ['documents', 'Documents'], ['settings', 'Settings']] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const { watchlist, problem } = useStore();
  const [tab, setTab] = useState<Tab>('today');
  const [company, setCompany] = useState<Instrument | null>(null);

  const go = (next: Tab) => {
    setTab(next);
    setCompany(null);
  };

  return (
    <div className="app">
      <header>
        <button className="brand" onClick={() => go('today')}>
          <img src={icon} alt="" width="26" height="26" />
          Stockisticated
        </button>
        <nav>
          {TABS.map(([id, label]) => (
            <button key={id} aria-current={!company && tab === id ? 'page' : undefined} onClick={() => go(id)}>
              {label}
            </button>
          ))}
        </nav>
        {backend.desktop && (
          <div className="quick" role="group" aria-label="Small windows">
            <button onClick={() => backend.openWindow('popup')}>Quick prices</button>
            <button onClick={() => backend.openWindow('widget')}>Widget</button>
          </div>
        )}
        <Search onPick={setCompany} />
      </header>
      <main>
        {problem && <p className="problem" role="alert">Your saved data couldn’t be read: {problem}. Restart the app to try again.</p>}
        {watchlist === null ? null : company ? (
          <Company key={instrumentKey(company)} instrument={company} onBack={() => setCompany(null)} />
        ) : tab === 'today' ? (
          <Today onOpen={setCompany} onDocuments={() => go('documents')} />
        ) : tab === 'watchlist' ? (
          <Watchlist onOpen={setCompany} />
        ) : tab === 'markets' ? (
          <Markets onOpen={setCompany} />
        ) : tab === 'documents' ? (
          <Documents onOpen={setCompany} />
        ) : (
          <Settings />
        )}
      </main>
      <footer>Stockisticated explains price changes. It never tells you to buy, sell or hold.</footer>
    </div>
  );
}
