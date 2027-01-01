import { useState, type FormEvent, type ReactNode } from 'react';
import { forget, newCode, pull, push } from '../data/server';
import { useStore } from '../data/store';

export function Sync() {
  const { watchlist, setWatchlist, sync, setSync, syncError } = useStore();
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = (action: () => Promise<void>) => () => {
    setProblem(null);
    action().catch((error) => setProblem(String(error)));
  };

  const start = attempt(async () => {
    const code = newCode();
    const version = await push({ code, version: 0 }, watchlist!);
    await setSync({ code, version: version as number });
  });
  const join = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code')).trim().toLowerCase();
    attempt(async () => {
      const saved = await pull(code);
      if (!saved) throw 'No list is saved under this code.';
      setWatchlist(saved.data.watchlist);
      await setSync({ code, version: saved.version });
    })();
  };
  const stop = attempt(async () => {
    await forget(sync!.code);
    await setSync(null);
  });

  let body: ReactNode;
  if (sync) {
    body = (
      <>
        <p>Enter this code in the app, the web version or a widget to share this list. Anyone who has it can see and change the list.</p>
        <p><code>{sync.code}</code></p>
        <div className="buttons">
          <button onClick={() => navigator.clipboard.writeText(sync.code)}>Copy code</button>
          <button onClick={attempt(() => setSync(null))}>Stop on this device</button>
          <button onClick={stop}>Delete the synced list</button>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <p>Share your watchlist between devices with a code. There’s no account, and only the list is saved.</p>
        <button onClick={start}>Create a sync code</button>
        <form onSubmit={join}>
          <label>Or enter a code from another device<input id="sync-code" name="code" required minLength={26} maxLength={26} autoComplete="off" spellCheck={false} /></label>
          <button>Use this code</button>
          <p className="quiet">This replaces the list on this device.</p>
        </form>
      </>
    );
  }
  return (
    <section>
      <h3>Sync</h3>
      {body}
      {(problem ?? syncError) && <p className="problem" role="alert">{problem ?? syncError}</p>}
    </section>
  );
}
