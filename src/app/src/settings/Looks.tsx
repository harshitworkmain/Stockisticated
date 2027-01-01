import { useState } from 'react';
import { currentLook, motions, saveLook, themes, type Look } from '../data/look';

export function Looks() {
  const [look, setLook] = useState(currentLook);
  const pick = <K extends keyof Look>(field: K, choices: Record<Look[K], string>, label: string) => (
    <div className="choice">
      <span>{label}</span>
      <div className="pages" role="group" aria-label={label}>
        {(Object.entries(choices) as [Look[K], string][]).map(([id, name]) => (
          <button key={id} aria-pressed={look[field] === id} onClick={() => { const next = { ...look, [field]: id }; setLook(next); saveLook(next); }}>{name}</button>
        ))}
      </div>
    </div>
  );
  return (
    <section>
      <h3>Look</h3>
      {pick('theme', themes, 'Theme')}
      {pick('motion', motions, 'Motion')}
    </section>
  );
}
