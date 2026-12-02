// Glossary marks (docs/03 §3, docs/08 §6): in the simple voice a technical word is underlined
// with dots and explained in one sentence on hover, on keyboard focus or on a tap. Which words are
// marked is decided in the core; only the first use in a block is marked.
import { type GlossaryKey, type GlossSegment, glossTexts } from '@seyir/core';
import { useId, useState } from 'react';
import { useT } from './i18n.ts';
import { useUi } from './store.ts';

function Term({ text, term }: { text: string; term: GlossaryKey }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className="gloss"
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={() => setOpen(!open)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
      data-testid="gloss"
      data-term={term}
    >
      {text}
      {open && (
        <span role="tooltip" id={id} className="gloss-tip" data-testid="gloss-tip">
          {t(term)}
        </span>
      )}
    </button>
  );
}

/** One text with its marked words. */
export function Glossed({ parts }: { parts: readonly GlossSegment[] }) {
  let at = 0;
  const keyed = parts.map((p) => {
    const key = `g${at}`;
    at += typeof p === 'string' ? p.length : p.text.length;
    return { key, p };
  });
  return <>{keyed.map(({ key, p }) => (typeof p === 'string' ? p : <Term key={key} text={p.text} term={p.key} />))}</>;
}

/** The texts of one block, split for marking; `undefined` in the expert voice, which marks nothing. */
export function useGloss(texts: readonly string[]): GlossSegment[][] | undefined {
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  return voice === 'simple' ? glossTexts(texts, lang) : undefined;
}

/** One sentence of the interface's own, its technical words marked in the simple voice. */
export function GlossedText({ text }: { text: string }) {
  const [parts] = useGloss([text]) ?? [];
  return parts ? <Glossed parts={parts} /> : text;
}
