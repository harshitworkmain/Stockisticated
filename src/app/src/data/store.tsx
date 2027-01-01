import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  changeOf, displayName, GOLD, instrumentKey, isOpen, moveOver, signals, tradingDay,
  type Candle, type Instrument, type MarketRow, type Signals, type SourceId,
} from 'stockisticated-core';
import type { Backend, Readings } from './backend';
import { desktop } from './desktop';
import { pull, push, type Synced } from './server';
import { web } from './web';

export const backend: Backend = '__TAURI_INTERNALS__' in window ? desktop : web;

const share = (symbol: string, name: string, isin: string, token: string): Instrument => ({
  segment: 'nse_equity', symbol, name, isin, ids: { upstox: `NSE_EQ|${isin}`, angel_one: `NSE:${token}` },
});
const STARTER: Instrument[] = [
  { segment: 'nse_index', symbol: 'NIFTY', name: 'Nifty 50', isin: null, ids: { upstox: 'NSE_INDEX|Nifty 50', angel_one: 'NSE:99926000' } },
  share('RELIANCE', 'Reliance Industries', 'INE002A01018', '2885'),
  share('HDFCBANK', 'HDFC Bank', 'INE040A01034', '1333'),
  share('SBIN', 'State Bank of India', 'INE062A01020', '3045'),
  share('WIPRO', 'Wipro', 'INE075A01022', '3787'),
  GOLD,
];

export type History = { candles: Candle[] } | { error: string };

interface Store {
  watchlist: Instrument[] | null;
  problem: string | null;
  setWatchlist(next: Instrument[]): void;
  readings: Readings;
  history: Record<string, History>;
  needHistory(instrument: Instrument): void;
  connected: SourceId[];
  refreshConnected(): Promise<void>;
  sync: Synced | null;
  syncError: string | null;
  setSync(next: Synced | null): Promise<void>;
}

const Context = createContext<Store | null>(null);
export const useStore = () => use(Context)!;

export function StoreProvider({ children }: { children: ReactNode }) {
  const [watchlist, setList] = useState<Instrument[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [readings, setReadings] = useState<Readings>({});
  const [history, setHistory] = useState<Record<string, History>>({});
  const [connected, setConnected] = useState<SourceId[]>([]);
  const [sync, setSyncState] = useState<Synced | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const asked = useRef(new Set<string>());
  const before = useRef('');

  const refreshConnected = useCallback(async () => {
    const next = await backend.connected();
    setConnected(next);
    if (next.join() === before.current) return;
    before.current = next.join();
    asked.current.clear();
    setHistory({});
  }, []);

  useEffect(() => {
    backend.onSetting((key, value) => {
      if (key === 'watchlist') setList(value as Instrument[]);
      if (key === 'sync') setSyncState(value as Synced | null);
    });
    void (async () => {
      const saved = await backend.load<Instrument[]>('watchlist');
      setList(saved ?? STARTER);
      if (!saved) await backend.save('watchlist', STARTER);
      setSyncState(await backend.load<Synced>('sync'));
      await refreshConnected();
      backend.onReadings(setReadings);
    })().catch((error) => setProblem(String(error)));
  }, []);

  const needHistory = useCallback((instrument: Instrument) => {
    const key = instrumentKey(instrument);
    if (asked.current.has(key)) return;
    asked.current.add(key);
    backend.candles(instrument).then(
      (candles) => setHistory((h) => ({ ...h, [key]: { candles } })),
      (error) => {
        setHistory((h) => ({ ...h, [key]: { error: String(error) } }));
        setTimeout(() => asked.current.delete(key), 60_000);
      },
    );
  }, []);

  const setSync = useCallback(async (next: Synced | null) => {
    await backend.save('sync', next);
    setSyncState(next);
  }, []);

  const saveSynced = useCallback(async (current: Synced, list: Instrument[]) => {
    const result = await push(current, list);
    if (typeof result === 'number') {
      await setSync({ ...current, version: result });
      return;
    }
    const theirs = result.data.watchlist;
    const known = new Set(theirs.map(instrumentKey));
    const merged = [...theirs, ...list.filter((i) => !known.has(instrumentKey(i)))];
    const version = await push({ ...current, version: result.version }, merged);
    if (typeof version !== 'number') throw 'Another device is changing the list. Try again in a moment.';
    await backend.save('watchlist', merged);
    setList(merged);
    await setSync({ ...current, version });
  }, [setSync]);

  const setWatchlist = useCallback((next: Instrument[]) => {
    setList(next);
    void backend.save('watchlist', next);
    if (sync) saveSynced(sync, next).then(() => setSyncError(null), (e) => setSyncError(String(e)));
  }, [sync, saveSynced]);

  useEffect(() => {
    if (!sync) return;
    const check = async () => {
      try {
        const saved = await pull(sync.code);
        if (saved && saved.version > sync.version) {
          await backend.save('watchlist', saved.data.watchlist);
          setList(saved.data.watchlist);
          await setSync({ ...sync, version: saved.version });
        }
        setSyncError(null);
      } catch (error) {
        setSyncError(String(error));
      }
    };
    void check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [sync, setSync]);

  return (
    <Context value={{
      watchlist, problem, setWatchlist, readings, history, needHistory,
      connected, refreshConnected, sync, syncError, setSync,
    }}>
      {children}
    </Context>
  );
}

/** Keeps prices coming for a page's instruments, not only for the watchlist. */
export function useFollow(instruments: Instrument[]) {
  const wanted = instruments.map(instrumentKey).join();
  useEffect(() => {
    backend.follow(instruments);
    return () => backend.follow([]);
    // The keys say whether the list changed.
  }, [wanted]);
}

/** Everything known about one instrument, with its history requested on first use. */
export function useInstrument(instrument: Instrument) {
  const { readings, history, needHistory } = useStore();
  const key = instrumentKey(instrument);
  useEffect(() => needHistory(instrument));
  const reading = readings[key] ?? null;
  const past = history[key] ?? null;
  return { reading, past, facts: compare(instrument, reading?.quote ?? null, past) };
}

/** Each market with its changes over the spans the Markets page compares. */
export function useRows(instruments: Instrument[]): MarketRow[] {
  const { readings, history, needHistory } = useStore();
  useEffect(() => instruments.forEach(needHistory));
  return instruments.map((instrument) => {
    const key = instrumentKey(instrument);
    const quote = readings[key]?.quote ?? null;
    const past = history[key];
    const candles = past && 'candles' in past ? past.candles : [];
    const price = quote?.price ?? null;
    const over = (days: number) => (price === null ? null : moveOver(candles, price, days, instrument.segment));
    return {
      symbol: instrument.symbol, name: displayName(instrument), segment: instrument.segment, price, candles,
      day: changeOf(quote, instrument.segment), month: over(30), quarter: over(91), year: over(364),
    };
  });
}

export function compare(instrument: Instrument, quote: Readings[string]['quote'], past: History | null): Signals | null {
  if (!quote || !past || 'error' in past) return null;
  return signals(quote, past.candles, {
    segment: instrument.segment,
    today: tradingDay(quote),
    closed: !isOpen(instrument.segment),
  });
}
