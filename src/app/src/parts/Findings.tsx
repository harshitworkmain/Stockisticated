import type { CSSProperties } from 'react';
import type { Finding } from 'stockisticated-core';

export function Findings({ items }: { items: (Finding | null)[] }) {
  const found = items.filter((item) => item !== null);
  if (!found.length) return null;
  return (
    <ul className="findings">
      {found.map(({ title, detail }, n) => <li key={title} style={{ '--n': n } as CSSProperties}><h2>{title}</h2><p>{detail}</p></li>)}
    </ul>
  );
}
