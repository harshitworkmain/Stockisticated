import type { Login } from './backend';

/** Reads the keys this app can use from the text of a .env file. Everything else in it is ignored. */
export function loginsFrom(text: string): Login[] {
  const values = new Map(
    text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((line) => {
      const [, name, value] = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
      const plain = value?.replace(/^(["'])(.*)\1$/, '$2');
      return plain ? [[name, plain] as const] : [];
    }),
  );
  const [upstox, coingecko, id, secret] = ['UPSTOX_TOKEN', 'COINGECKO_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'].map((name) => values.get(name));
  return [
    ...(upstox ? [{ source: 'upstox', key: upstox } as const] : []),
    ...(coingecko ? [{ source: 'coingecko', key: coingecko } as const] : []),
    ...(id && secret ? [{ source: 'alpaca', key: `${id}:${secret}` } as const] : []),
  ];
}
