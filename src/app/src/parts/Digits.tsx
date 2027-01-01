import { useEffect, useRef } from 'react';

/** A number in which only the digits that changed roll in, so it stays readable. */
export function Digits({ text, tone = '' }: { text: string; tone?: string }) {
  const last = useRef(text);
  useEffect(() => {
    last.current = text;
  }, [text]);
  const old = last.current;
  return (
    <span className={`number ${tone}`}>
      {text === old ? text : [...text].map((char, i) => {
        const from = text.length - i;
        return char === old.at(-from) ? char : <i key={`${from}${char}`} className="roll">{char}</i>;
      })}
    </span>
  );
}
