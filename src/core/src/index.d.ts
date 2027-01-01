export type Segment =
  | 'nse_equity' | 'nse_index' | 'nse_derivative'
  | 'bse_equity' | 'bse_index' | 'bse_derivative'
  | 'us_equity' | 'bond' | 'commodity' | 'world_index' | 'world_commodity'
  | 'currency' | 'fund' | 'yield' | 'crypto' | 'metal';
export type SourceId =
  | 'upstox' | 'upstox_open' | 'angel_one' | 'alpaca' | 'coingecko' | 'coinpaprika' | 'metalcharts'
  | 'frankfurter' | 'mfapi' | 'treasury' | 'ecb';
export type Currency = 'INR' | 'USD';
export type Freshness = 'live' | 'closed' | 'latest' | 'stale' | 'unknown';
export type ErrorCode =
  | 'key_needed' | 'login_needed' | 'no_permission' | 'rate_limited'
  | 'no_data' | 'not_covered' | 'unreachable' | 'failed';

export interface Instrument {
  segment: Segment;
  symbol: string;
  name: string;
  isin: string | null;
  ids: Partial<Record<Exclude<SourceId, 'upstox_open'>, string>>;
  expiry?: string | null;
}
export interface Quote {
  price: number;
  /** Null for index levels abroad and for yields. */
  currency: Currency | null;
  base: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  source: SourceId;
  as_of: string | null;
  /** Published once a day, so only the date of `as_of` counts. */
  daily: boolean;
  fetched_at: string;
}
export interface Reading {
  quote: Quote | null;
  error: ErrorCode | null;
}
export interface Candle {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
}
export interface Signal {
  kind: 'move' | 'high' | 'low' | 'gap' | 'volume' | 'streak';
  weight: number;
  title: string;
  detail: string;
}
export interface Signals {
  enough: boolean;
  items: Signal[];
  usual?: number;
  ratio?: number | null;
  change?: number | null;
  high?: number;
  low?: number;
  span?: string;
}
export interface Source {
  name: string;
  segments: Segment[];
  needsKey: boolean;
  pollEvery: number;
  credit?: { text: string; url: string };
}
export type Keys = Partial<Record<SourceId, string>>;
export type Get = (url: string, headers: Record<string, string>, text?: boolean) => Promise<{ status: number; body: any }>;

export const sources: Record<Exclude<SourceId, 'angel_one'>, Source>;
export const GOLD: Instrument;
export const errorText: Record<ErrorCode, string>;
export const freshnessText: Record<Freshness, string>;
export function instrumentKey(instrument: Instrument): string;
export function nextRead(source: Exclude<SourceId, 'angel_one'>, error: ErrorCode | null, now?: number): number;
export function pickSource(instrument: Instrument, keys: Keys): Exclude<SourceId, 'angel_one'>;
export function errorFor(status: number): ErrorCode;
export function readQuotes(
  instruments: Instrument[], keys: Keys, get: Get, options?: { currency?: Currency; now?: () => number; onPart?: (part: Record<string, Reading>) => void },
): Promise<Record<string, Reading>>;
export function readHistory(
  instrument: Instrument, keys: Keys, get: Get, options?: { currency?: Currency; now?: number },
): Promise<Candle[]>;
export interface Minute {
  time: number;
  close: number;
}
export function readMinutes(instrument: Instrument, keys: Keys, get: Get): Promise<Minute[]>;
/** The list a device shares through a sync code, as it last left the server. */
export interface SyncState {
  code: string;
  version: number;
  list: string;
}
export type Send = (method: 'GET' | 'PUT', url: string, headers: Record<string, string>, body?: string) => Promise<{ status: number; body: any }>;
export function syncList(server: string, code: string, list: string, state: SyncState | null, send: Send): Promise<{ list: string; state: SyncState } | null>;
export type Kind = 'stocks' | 'funds' | 'crypto' | 'commodities' | 'fno' | 'bonds' | 'currencies';
export const kinds: Record<Kind, Segment[]>;
export const markets: { name: string; instruments: Instrument[] }[];
export function findMarkets(query: string, kind?: Kind | null): Instrument[];
export function searchCoins(query: string, get: Get): Promise<Instrument[]>;
export function signals(quote: Quote | null, candles: Candle[], options: { today: string; segment?: Segment; closed?: boolean }): Signals;
export function freshness(quote: Quote, segment: Segment, pollEvery: number, now?: number): Freshness;
export function tradingDay(quote: Quote): string;
export function isOpen(segment: Segment, now?: number): boolean;
export function displayName(instrument: Instrument): string;
export function detailName(instrument: Instrument): string;
export function formatPrice(value: number, currency: Currency | null, segment?: Segment): string;
export function formatPercent(value: number, sign?: boolean): string;
export function formatNumber(value: number, decimals?: number, indian?: boolean): string;
export function changeOf(quote: Quote | null | undefined, segment: Segment): number | null;
export function moveBetween(from: number, to: number, segment: Segment): number;
export function formatMove(value: number, segment: Segment, sign?: boolean): string;
export function whenText(quote: Quote, now?: number): string;
export const segmentText: Record<Segment, string>;

/** One market as the Markets page reads it. The spans are changes since then, in percent or yield points. */
export interface MarketRow {
  symbol: string;
  name: string;
  segment: Segment;
  price: number | null;
  day: number | null;
  month: number | null;
  quarter: number | null;
  year: number | null;
  candles: Candle[];
}
export type Span = 'day' | 'month' | 'quarter' | 'year';
export interface Finding {
  title: string;
  detail: string;
}
export const readings: {
  world(rows: MarketRow[]): Finding | null;
  sectors(rows: MarketRow[], span?: Span, words?: string): Finding | null;
  swings(vix?: MarketRow): (Finding & { month: number; below: number }) | null;
  sizes(nifty?: MarketRow, small?: MarketRow): Finding | null;
  rupee(rows: MarketRow[]): Finding | null;
  oil(brent?: MarketRow): Finding | null;
  gold(gold?: MarketRow, nifty?: MarketRow): Finding | null;
  crypto(rows: MarketRow[]): Finding | null;
  curve(rows: MarketRow[], now?: number): Finding | null;
  borrowing(rows: MarketRow[]): Finding | null;
};
export interface EconomicSeries {
  id: string;
  name: string;
  unit: '%' | 'thousand' | 'one';
  period: 'year' | 'month' | 'day';
  points: [string, number][];
}
export function readSeries(series: EconomicSeries): { text: string; mean: number; means: string | null } | null;
export function readEconomy(series: EconomicSeries[]): Finding[];
export function moveOver(candles: Candle[], price: number, days: number, segment: Segment, now?: number): number | null;
export function valueBefore(candles: Candle[], days: number, now?: number): number | null;
export function placeInYear(candles: Candle[], price: number): { at: number; low: number; high: number } | null;
export function together(a: Candle[], b: Candle[]): number | null;
