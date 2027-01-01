import { useRef, useState, type ChangeEvent } from 'react';
import type { SourceId } from 'stockisticated-core';
import { loginsFrom } from '../data/keys';
import { backend, useStore } from '../data/store';

const NAMES: Partial<Record<SourceId, string>> = { upstox: 'Upstox', alpaca: 'Alpaca', coingecko: 'CoinGecko' };

export function KeysFile() {
  const { refreshConnected } = useStore();
  const [results, setResults] = useState<[string, string | null][] | string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const read = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setResults('Checking the keys');
    const logins = loginsFrom(await file.text());
    event.target.value = '';
    const done: [string, string | null][] = [];
    for (const login of logins) {
      const problem = await backend.connect(login).then(() => null, String);
      done.push([NAMES[login.source]!, problem]);
    }
    await refreshConnected();
    setResults(done.length ? done : 'There are no keys for this app in that file.');
  };

  return (
    <div className="source">
      <div className="title">
        <div><b>Add keys from a file</b><p className="quiet">Your .env file is read on this computer. Nothing is uploaded.</p></div>
        <button onClick={() => input.current!.click()}>Choose file</button>
        <input id="keys-file" ref={input} type="file" hidden onChange={read} />
      </div>
      {typeof results === 'string' ? <p role="status">{results}</p>
        : results?.map(([name, problem]) => <p key={name} role="status" className={problem ? 'problem' : 'up'}>{problem ?? `${name} connected`}</p>)}
    </div>
  );
}
