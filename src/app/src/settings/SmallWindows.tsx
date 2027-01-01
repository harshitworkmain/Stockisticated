import { useEffect, useState } from 'react';
import { backend } from '../data/store';

export function SmallWindows() {
  const [starts, setStarts] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const ask = (on?: boolean) => backend.autostart(on).then(setStarts, (e) => setProblem(String(e)));
  useEffect(() => void ask(), []);
  return (
    <section>
      <h3>Quick prices and widget</h3>
      <p>Open them from the top of this window or from the icon near the clock. The widget comes back where you left it.</p>
      <p>Closing this window keeps both running. To stop everything, right-click the icon near the clock and pick Quit.</p>
      {starts !== null && (
        <label className="inline">
          <input id="autostart" type="checkbox" checked={starts} onChange={(e) => void ask(e.target.checked)} />
          Start quietly when I sign in to this computer
        </label>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}
