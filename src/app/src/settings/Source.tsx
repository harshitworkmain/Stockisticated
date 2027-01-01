import { useEffect, useState, type FormEvent } from 'react';
import type { SourceId } from 'stockisticated-core';
import type { Login } from '../data/backend';
import { backend, useStore } from '../data/store';

const DAILY = ['pin', 'totp'];

export function Source({ id, name, gives, help, link, fields, hint }: {
  id: SourceId; name: string; gives: string; help: string; link: [string, string]; fields: [string, string][]; hint?: string;
}) {
  const { connected, refreshConnected } = useStore();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<string | null>(null);
  const on = connected.includes(id);
  useEffect(() => {
    if (id === 'angel_one') void backend.remembered().then(setClient);
  }, [id, on]);
  const asked = client ? fields.filter(([field]) => DAILY.includes(field)) : fields;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      await refreshConnected();
      setOpen(false);
    } catch (error) {
      setProblem(String(error));
    }
    setBusy(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
    const login = id === 'alpaca' ? { key: `${values.id}:${values.secret}` } : values;
    void run(() => backend.connect({ source: id, ...login } as Login));
  };

  return (
    <div className="source">
      <div className="title">
        <div><b>{name}</b><p className="quiet">{gives}</p></div>
        {on ? (
          <button disabled={busy} onClick={() => run(() => backend.disconnect(id))}>Disconnect</button>
        ) : (
          <button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Cancel' : client ? 'Sign in' : 'Connect'}</button>
        )}
      </div>
      {on && <p className="up">Connected</p>}
      {client && !on && !open && <p className="quiet">Signed out. Prices arrive once a minute until you sign in again.</p>}
      {open && !on && (
        <form onSubmit={submit}>
          {client ? (
            <p>
              Signing in as {client}.{' '}
              <button type="button" className="link" onClick={() => backend.disconnect(id).then(() => setClient(null), (e) => setProblem(String(e)))}>
                Forget this account
              </button>
            </p>
          ) : (
            <p>{help} <button type="button" className="link" onClick={() => backend.openUrl(link[1])}>{link[0]}</button></p>
          )}
          {asked.map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                id={`${id}-${field}`} name={field} required autoComplete="off" spellCheck={false}
                type={['id', 'client_code', 'totp'].includes(field) ? 'text' : 'password'}
              />
            </label>
          ))}
          {hint && <p className="quiet">{hint}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Checking' : `Connect ${name}`}</button>
        </form>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
