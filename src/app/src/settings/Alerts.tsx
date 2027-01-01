import { useEffect, useState } from 'react';
import { backend } from '../data/store';

export function Alerts() {
  const [limit, setLimit] = useState<number | 'off' | null>(null);
  useEffect(() => void backend.load<number | 'off'>('alert').then((saved) => setLimit(saved ?? 3)), []);
  if (limit === null) return null;
  const change = (next: number | 'off') => {
    setLimit(next);
    void backend.save('alert', next);
  };
  return (
    <section>
      <h3>Alerts</h3>
      <label className="inline">
        <input id="alerts-on" type="checkbox" checked={limit !== 'off'} onChange={(e) => change(e.target.checked ? 3 : 'off')} />
        Notify me once a day when something in my list moves
        <select id="alerts-limit" disabled={limit === 'off'} value={limit} onChange={(e) => change(Number(e.target.value))}>
          {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n}% or more</option>)}
        </select>
      </label>
      <p className="quiet">Alerts use prices that are still moving, so they stay quiet when a market is closed.</p>
    </section>
  );
}
