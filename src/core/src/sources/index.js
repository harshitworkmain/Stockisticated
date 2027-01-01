import { alpaca, alpacaHistory, alpacaToday } from './alpaca.js';
import { ask, Problem } from './common.js';
import { coingecko, coingeckoHistory, coinpaprika, coinpaprikaHistory } from './crypto.js';
import { fundHistory, mfapi } from './funds.js';
import { frankfurter, metalcharts, ratesHistory } from './rates.js';
import { upstox, upstoxHistory, upstoxOpen, upstoxToday } from './upstox.js';
import { ecb, ecbHistory, treasury, treasuryHistory } from './yields.js';

export { errorFor } from './common.js';
export { searchCoins } from './crypto.js';

/**
 * Each source turns ids into web requests and replies into quotes keyed by id.
 * It does no networking, so browsers, GNOME and KDE can all use it.
 * The first one that fits an instrument and has its key is used.
 */
export const sources = {
  upstox, upstox_open: upstoxOpen, alpaca, coingecko, coinpaprika, metalcharts, frankfurter, mfapi, treasury, ecb,
};

export const instrumentKey = ({ ids }) =>
  ids.upstox ?? ids.alpaca ?? ids.coingecko ?? ids.coinpaprika ?? ids.metalcharts ?? ids.frankfurter ?? ids.mfapi ?? ids.treasury ?? ids.ecb;

/** The source for an instrument, given the keys the person has added. */
export function pickSource(instrument, keys) {
  const fits = Object.keys(sources).filter(
    (id) => sources[id].segments.includes(instrument.segment) && instrument.ids[sources[id].idKey],
  );
  return fits.find((id) => !sources[id].needsKey || keys[id]) ?? fits[0];
}

const RETRY = 30_000;

/** When to read an instrument's source again: soon after a network failure, otherwise at the source's own pace. */
export const nextRead = (source, error, now = Date.now()) =>
  now + (error === 'unreachable' || error === 'failed' ? RETRY : sources[source].pollEvery);

async function readBatch(sourceId, members, { key, currency, get, now }) {
  const source = sources[sourceId];
  if (source.needsKey && !key) throw new Problem('key_needed');
  if (source.read) return source.read(members, { key, get, now });
  const ids = members.map((m) => m.ids[source.idKey]);
  const request = source.request(ids, { key, currency, now });
  return source.parse(await ask(get, request.url, request), { ids, currency, now });
}

const TOGETHER = 6;
const FATAL = ['key_needed', 'login_needed', 'rate_limited', 'unreachable'];

/**
 * Fetches quotes for a list of instruments. `get(url, headers, text)` resolves to
 * `{status, body}` with parsed JSON (or plain text when asked), or rejects when the network fails.
 * `onPart` gets the readings of each source as soon as it answers, so a slow one holds up nobody else.
 */
export async function readQuotes(instruments, keys, get, { currency, now = Date.now, onPart = () => {} } = {}) {
  const groups = new Map();
  for (const instrument of instruments) {
    const id = pickSource(instrument, keys);
    groups.set(id, [...(groups.get(id) ?? []), instrument]);
  }

  const readGroup = async ([sourceId, members]) => {
    const readings = {};
    if (!sourceId) {
      members.forEach((member) => { readings[instrumentKey(member)] = { quote: null, error: 'not_covered' }; });
      return readings;
    }
    const { batch, idKey } = sources[sourceId];
    const batches = [];
    for (let i = 0; i < members.length; i += batch) batches.push(members.slice(i, i + batch));
    let stopped = null;
    const worker = async () => {
      while (batches.length) {
        const part = batches.shift();
        let quotes = {};
        let error = stopped;
        if (!error) {
          try {
            quotes = await readBatch(sourceId, part, { key: keys[sourceId], currency, get, now: now() });
          } catch (problem) {
            error = problem.code ?? 'failed';
            if (FATAL.includes(error)) stopped = error;
          }
        }
        part.forEach((member) => {
          const quote = quotes[member.ids[idKey]] ?? null;
          readings[instrumentKey(member)] = { quote, error: quote ? null : (error ?? 'no_data') };
        });
      }
    };
    await Promise.all(Array.from({ length: TOGETHER }, worker));
    onPart(readings);
    return readings;
  };
  return Object.assign({}, ...(await Promise.all([...groups].map(readGroup))));
}

/** One year of daily prices, oldest first. Throws an error whose `code` is an error code. */
export async function readHistory(instrument, keys, get, { currency = 'INR', now = Date.now() } = {}) {
  const { ids } = instrument;
  const key = (source) => {
    if (!keys[source]) throw new Problem('key_needed');
    return keys[source];
  };
  if (ids.upstox) return upstoxHistory(ids.upstox, get, now);
  if (ids.alpaca) return alpacaHistory(ids.alpaca, key('alpaca'), get, now);
  if (ids.metalcharts ?? ids.frankfurter) return ratesHistory(ids.metalcharts ?? ids.frankfurter, get, now);
  if (ids.mfapi) return fundHistory(ids.mfapi, get, now);
  if (ids.treasury) return treasuryHistory(ids.treasury, get, now);
  if (ids.ecb) return ecbHistory(ids.ecb, get);
  const source = pickSource(instrument, keys);
  if (source === 'coinpaprika') return coinpaprikaHistory(ids.coinpaprika, get, now, currency);
  if (source === 'coingecko') return coingeckoHistory(ids.coingecko, key('coingecko'), get, currency);
  throw new Problem('not_covered');
}

/** Today's prices minute by minute, as `{time, close}`, where the source has them. */
export async function readMinutes(instrument, keys, get) {
  const { upstox: id, alpaca: symbol } = instrument.ids;
  if (id) return upstoxToday(id, get);
  if (!symbol) return [];
  if (!keys.alpaca) throw new Problem('key_needed');
  return alpacaToday(symbol, keys.alpaca, get, Date.now());
}
