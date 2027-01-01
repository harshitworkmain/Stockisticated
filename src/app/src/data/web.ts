import {
  findMarkets, freshness, instrumentKey, kinds, nextRead, pickSource, readHistory, readMinutes, readQuotes, searchCoins, sources,
  type Get, type Instrument, type Keys, type Reading as CoreReading, type SourceId,
} from 'stockisticated-core';
import { withMarkets, type Backend, type Readings } from './backend';
import { relayed, searchServer } from './server';

const TICK = 2000;
const TIMEOUT = 15_000;

const get: Get = async (url, headers, text = false) => {
  const reply = await fetch(relayed(url), { headers, signal: AbortSignal.timeout(TIMEOUT) });
  return { status: reply.status, body: !reply.ok ? null : text ? await reply.text() : await reply.json() };
};

const read = <T,>(key: string): T | null => JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
const keys = () => read<Keys>('keys') ?? {};

const last = new Map<string, { instrument: Instrument; reading: CoreReading }>();
const due = new Map<SourceId, number>();
const settingListeners = new Set<(key: string, value: unknown) => void>();
let coins: Instrument[] | null = null;
let followed: Instrument[] = [];
let busy = false;

function reset() {
  last.clear();
  due.clear();
  coins = null;
}

async function refresh() {
  const now = Date.now();
  const all = new Map([...(read<Instrument[]>('watchlist') ?? []), ...followed].map((i) => [instrumentKey(i), i]));
  const wanted = [...all.values()].filter((instrument) => {
    const source = pickSource(instrument, keys());
    return !last.has(instrumentKey(instrument)) || (due.get(source) ?? 0) <= now;
  });
  if (!wanted.length) return false;
  const byKey = new Map(wanted.map((i) => [instrumentKey(i), i]));
  const onPart = (part: Record<string, CoreReading>) => {
    for (const [key, { quote, error }] of Object.entries(part)) {
      const instrument = byKey.get(key)!;
      const source = pickSource(instrument, keys());
      if ((due.get(source) ?? 0) <= now) due.set(source, nextRead(source, error, now));
      last.set(key, { instrument, reading: { quote: quote ?? last.get(key)?.reading.quote ?? null, error } });
    }
    readingListener(readings());
  };
  await readQuotes(wanted, keys(), get, { onPart });
  return true;
}

function readings(): Readings {
  return Object.fromEntries(
    [...last].map(([key, { instrument, reading }]) => {
      const { quote } = reading;
      const poll = quote && quote.source !== 'angel_one' ? sources[quote.source].pollEvery : 0;
      return [key, { ...reading, freshness: quote && freshness(quote, instrument.segment, poll) }];
    }),
  );
}

let readingListener: (readings: Readings) => void = () => {};

async function update(always = false) {
  if (busy) return;
  busy = true;
  const changed = document.visibilityState === 'visible' && (await refresh().catch(() => false));
  busy = false;
  if (changed || always) readingListener(readings());
}

const throwCode = (error: { code?: string }): never => {
  throw error.code ?? 'failed';
};

async function loadCoins(): Promise<Instrument[]> {
  const key = keys().coingecko;
  if (!key) return [];
  const { status, body } = await get(
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=inr&per_page=250',
    { 'x-cg-demo-api-key': key },
  );
  if (status !== 200) return [];
  return body.map((coin: { id: string; symbol: string; name: string }) => ({
    segment: 'crypto', symbol: coin.symbol.toUpperCase(), name: coin.name, isin: null, ids: { coingecko: coin.id },
  }));
}

export const web: Backend = {
  desktop: false,
  load: async (key) => read(key),
  save: async (key, value) => {
    localStorage.setItem(key, JSON.stringify(value));
    settingListeners.forEach((listener) => listener(key, value));
  },
  onSetting: (listener) => {
    settingListeners.add(listener);
    addEventListener('storage', (event) => {
      if (event.key) listener(event.key, JSON.parse(event.newValue ?? 'null'));
    });
  },
  onReadings: (listener) => {
    readingListener = listener;
    let ticks = 0;
    setInterval(() => void update(ticks++ % 15 === 0), TICK);
    void update(true);
  },
  search: async (query, kind) => {
    const text = query.toUpperCase();
    const own = !kind || kind === 'crypto' ? (coins ??= await loadCoins()) : [];
    const matching = own.filter((i) => i.symbol.startsWith(text) || i.name.toUpperCase().includes(text)).slice(0, 4);
    const lookup = async () => {
      const [listed, coins] = await Promise.all([
        kind === 'crypto' ? [] : searchServer(query, kind && kinds[kind]).catch((error: unknown) => String(error)),
        (kind && kind !== 'crypto') || own.length ? matching : searchCoins(query, get),
      ]);
      const others = kind ? coins : coins.slice(0, 4);
      if (typeof listed === 'string' && !others.length) throw listed;
      return [...(typeof listed === 'string' ? [] : listed), ...others];
    };
    return withMarkets(findMarkets(query, kind), lookup());
  },
  candles: (instrument) => readHistory(instrument, keys(), get).catch(throwCode),
  minutes: (instrument) => readMinutes(instrument, keys(), get).catch(throwCode),
  follow: (instruments) => {
    followed = instruments;
    void update();
  },
  connected: async () => Object.keys(keys()) as SourceId[],
  remembered: async () => null,
  connect: async (login) => {
    if (login.source === 'angel_one') throw 'Angel One works in the desktop app only.';
    if (login.source === 'upstox') {
      const { url, headers } = {
        url: 'https://api.upstox.com/v3/market-quote/quotes?instrument_key=NSE_INDEX%7CNifty%2050',
        headers: { Accept: 'application/json', Authorization: `Bearer ${login.key}` },
      };
      const { status } = await get(url, headers);
      if (status !== 200) throw "Upstox didn't accept this token.";
    }
    if (login.source === 'alpaca') {
      const [id, secret] = login.key.split(':');
      const url = 'https://data.alpaca.markets/v2/stocks/trades/latest?symbols=AAPL&feed=iex';
      const { status } = await get(url, { 'APCA-API-KEY-ID': id, 'APCA-API-SECRET-KEY': secret ?? '' });
      if (status !== 200) throw "Alpaca didn't accept these keys.";
    }
    localStorage.setItem('keys', JSON.stringify({ ...keys(), [login.source]: login.key }));
    reset();
  },
  disconnect: async (source) => {
    const rest = keys();
    delete rest[source];
    localStorage.setItem('keys', JSON.stringify(rest));
    reset();
  },
  openUrl: (url) => void open(url, '_blank', 'noopener'),
  openWindow: () => {},
  hideWindow: () => {},
  autostart: async () => false,
};
