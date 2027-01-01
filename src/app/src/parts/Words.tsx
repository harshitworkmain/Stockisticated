import { Fragment, type CSSProperties } from 'react';

const order = (n: number) => ({ '--n': n }) as CSSProperties;

/** A page title whose letters drop into place. Screen readers get it as plain text. */
export function Title({ children: text }: { children: string }) {
  let n = 0;
  return (
    <h1 key={text} aria-label={text}>
      {text.split(' ').map((word, i) => (
        <Fragment key={i}>
          <span className="word" aria-hidden>{[...word].map((letter, j) => <i key={j} style={order(n++)}>{letter}</i>)}</span>{' '}
        </Fragment>
      ))}
    </h1>
  );
}
