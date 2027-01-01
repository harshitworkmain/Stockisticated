import { formatMove, type Segment, type Signals } from 'stockisticated-core';

/** Today's move drawn against the size of a usual day, which is the shaded middle. */
export function Ruler({ facts, segment }: { facts: Signals | null; segment: Segment }) {
  if (!facts?.enough || !facts.usual || facts.change == null) return <div className="ruler empty" />;
  const reach = Math.max(4, (facts.ratio ?? 0) * 1.1);
  const at = (times: number) => 50 + (times / reach) * 50;
  const spot = at(facts.change / facts.usual);
  const label = `Moved ${formatMove(facts.change, segment)}. A usual day is ${formatMove(facts.usual, segment, false)} either way.`;
  return (
    <div className="ruler" role="img" aria-label={label} title={label}>
      <i className="usual" style={{ left: `${at(-1)}%`, width: `${at(1) - at(-1)}%` }} />
      <i
        className={`reach ${facts.change < 0 ? 'down' : 'up'}`}
        style={{ left: `${Math.min(50, spot)}%`, width: `${Math.abs(spot - 50)}%` }}
      />
      <i className="zero" />
    </div>
  );
}
