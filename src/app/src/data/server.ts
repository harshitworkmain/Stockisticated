import type { EconomicSeries, Instrument, Segment } from 'stockisticated-core';

const SERVER = import.meta.env.VITE_SERVER ?? 'http://localhost:8000';

export type DocumentKind = 'results' | 'annual' | 'news' | 'meeting' | 'policy' | 'other';
export interface Filing {
  isin: string | null;
  symbol: string | null;
  title: string;
  kind: DocumentKind;
  /** Companies rarely say, so this can be a month or year only, written as its first day. */
  date: string | null;
  precision: 'day' | 'month' | 'year' | null;
  url: string;
  page: string;
  first_seen: string;
  backlog: boolean;
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${SERVER}/v1/${path}`, init).catch(() => {
    throw "Can't reach the Stockisticated server.";
  });
}

// Two sources don't let web pages read them, so the server passes their public replies on.
export const relayed = (url: string) =>
  /^https:\/\/(api\.mfapi\.in\/mf\/\d|home\.treasury\.gov\/)/.test(url) ? `${SERVER}/v1/relay?url=${encodeURIComponent(url)}` : url;

export async function searchServer(query: string, segments: Segment[] | null): Promise<Instrument[]> {
  const narrow = (segments ?? []).map((segment) => `&segment=${segment}`).join('');
  const reply = await call(`instruments?q=${encodeURIComponent(query.slice(0, 40))}${narrow}`);
  if (!reply.ok) throw "Search isn't working right now.";
  return reply.json();
}

type Filings = { ids: string[]; covered: string[]; filings: Filing[] };

/** In the batches the server accepts. */
export async function fetchFilings(isins: string[], symbols: string[]): Promise<Filings[]> {
  const batches = [['isin', isins, 100], ['symbol', symbols, 30]] as const;
  return Promise.all(batches.flatMap(([name, all, size]) =>
    Array.from({ length: Math.ceil(all.length / size) }, async (_, n) => {
      const ids = all.slice(n * size, (n + 1) * size);
      const reply = await call(`filings?${ids.map((id) => `${name}=${encodeURIComponent(id)}`).join('&')}`);
      if (!reply.ok) throw "Documents aren't loading right now.";
      return { ids, ...(await reply.json()) };
    })));
}

export async function fetchCompanies(): Promise<Instrument[]> {
  const reply = await call('companies');
  if (!reply.ok) throw "Companies aren't loading right now.";
  return reply.json();
}

export interface Economy {
  series: EconomicSeries[];
  credits: { text: string; url: string }[];
}

/** `fred` is read live with the server's own key, and is empty without one. */
export async function fetchEconomy(from: 'economy' | 'fred'): Promise<Economy> {
  const reply = await call(from);
  if (!reply.ok) throw `${from === 'fred' ? 'FRED figures' : 'Economic figures'} aren't loading right now.`;
  return reply.json();
}

export interface Synced {
  code: string;
  version: number;
}
type Saved = { version: number; data: { watchlist: Instrument[] } };

export function newCode(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  return Array.from(crypto.getRandomValues(new Uint8Array(26)), (byte) => letters[byte % 32]).join('');
}

const auth = (code: string) => ({ Authorization: `Bearer ${code}`, 'Content-Type': 'application/json' });

export async function pull(code: string): Promise<Saved | null> {
  const reply = await call('sync', { headers: auth(code) });
  if (reply.status === 404) return null;
  if (!reply.ok) throw reply.status === 401 ? "That isn't a sync code." : "Sync isn't working right now.";
  return reply.json();
}

/** Returns the saved version, or the newer copy when another device got there first. */
export async function push({ code, version }: Synced, watchlist: Instrument[]): Promise<number | Saved> {
  const reply = await call('sync', {
    method: 'PUT', headers: auth(code), body: JSON.stringify({ version, data: { watchlist } }),
  });
  if (reply.status === 409) return reply.json();
  if (!reply.ok) throw "Sync isn't working right now.";
  return (await reply.json()).version;
}

export async function forget(code: string): Promise<void> {
  const reply = await call('sync', { method: 'DELETE', headers: auth(code) });
  if (!reply.ok) throw "Couldn't delete the synced copy.";
}
