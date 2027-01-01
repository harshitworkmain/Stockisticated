import { instrumentKey, type Candle, type ErrorCode, type Freshness, type Instrument, type Kind, type Minute, type Quote, type SourceId } from 'stockisticated-core';

export interface Reading {
  quote: Quote | null;
  error: ErrorCode | null;
  freshness: Freshness | null;
}
export type Readings = Record<string, Reading>;
export type Login =
  | { source: 'upstox' | 'alpaca' | 'coingecko'; key: string }
  | { source: 'angel_one'; api_key?: string; client_code?: string; pin: string; totp: string };

/** What the interface needs from its surroundings. The desktop app and the web app each provide one. */
export interface Backend {
  desktop: boolean;
  load<T>(key: string): Promise<T | null>;
  save(key: string, value: unknown): Promise<void>;
  onSetting(listener: (key: string, value: unknown) => void): void;
  onReadings(listener: (readings: Readings) => void): void;
  search(query: string, kind: Kind | null): Promise<Instrument[]>;
  candles(instrument: Instrument): Promise<Candle[]>;
  minutes(instrument: Instrument): Promise<Minute[]>;
  /** Also reads prices for these while a page shows them. */
  follow(instruments: Instrument[]): void;
  connected(): Promise<SourceId[]>;
  /** The Angel One client code, when only the PIN and today's code are missing. */
  remembered(): Promise<string | null>;
  connect(login: Login): Promise<void>;
  disconnect(source: SourceId): Promise<void>;
  openUrl(url: string): void;
  openWindow(label: 'main' | 'widget' | 'popup'): void;
  hideWindow(): void;
  /** Whether the app starts with the computer, after changing it when `on` is given. */
  autostart(on?: boolean): Promise<boolean>;
}

/** Puts the fixed markets first and drops their doubles. They still show when the lookup fails. */
export async function withMarkets(markets: Instrument[], lookup: Promise<Instrument[]>): Promise<Instrument[]> {
  const first = markets.slice(0, 6);
  const found = await lookup.catch((error) => {
    if (first.length) return [];
    throw error;
  });
  const known = new Set(first.flatMap((i) => [instrumentKey(i), i.ids.coinpaprika]));
  return [...first, ...found.filter((i) => !known.has(instrumentKey(i)))];
}
