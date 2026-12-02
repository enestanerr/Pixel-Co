// The map's search box (docs/17 §3): items whose title, path or id holds the text, asked for as the
// person types (a short pause first). A list box under the field; the arrow keys move through it,
// Enter or a click selects the item for the side panel, Escape closes it.
import type { LayerId, MapNode } from '@seyir/core';
import { type KeyboardEvent, useEffect, useId, useState } from 'react';
import { SEARCH_SHOWN, useSearch } from '../data.ts';
import { useT } from '../i18n.ts';
import { useItemName, useMap, useNum } from './common.tsx';

/** How long typing pauses before the search is asked. */
const PAUSE_MS = 200;

export function MapSearch({ onChoose }: { onChoose: (id: string, layer: LayerId) => void }) {
  const t = useT();
  const num = useNum();
  const name = useItemName();
  const { projectId } = useMap();
  const fieldId = useId();
  const listId = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const wait = setTimeout(() => setQ(text.trim()), PAUSE_MS);
    return () => clearTimeout(wait);
  }, [text]);
  const results = useSearch(projectId, q);
  const page = q === '' ? undefined : results.data;
  const items = page?.items ?? [];
  const shown = open && q !== '';
  const at = Math.min(active, Math.max(0, items.length - 1));
  const optionId = (i: number) => `${listId}-${i}`;

  const choose = (n: MapNode) => {
    setOpen(false);
    onChoose(n.id, n.layer);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive(Math.min(at + 1, Math.max(0, items.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(0, at - 1));
    } else if (e.key === 'Enter') {
      const n = items[at];
      if (shown && n) {
        e.preventDefault();
        choose(n);
      }
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      setOpen(false);
    }
  };

  let status = '';
  if (shown) {
    if (results.isError) status = t('ui.map.searchFailed');
    else if (page && page.total === 0) status = t('ui.map.searchNone');
    else if (page && page.total > items.length) {
      status = t('ui.map.searchMore', { shown: num(Math.min(SEARCH_SHOWN, items.length)), count: num(page.total) });
    }
  }
  return (
    <div className="relative flex min-w-[14rem] flex-1 flex-col gap-0.5 sm:max-w-md">
      <label htmlFor={fieldId} className="text-[12px] text-muted">
        {t('ui.map.search')}
      </label>
      <input
        id={fieldId}
        type="search"
        role="combobox"
        aria-expanded={shown && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && items[at] ? optionId(at) : undefined}
        value={text}
        maxLength={200}
        placeholder={t('ui.map.searchHint')}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKey}
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        autoComplete="off"
        spellCheck={false}
        className="rounded-md border border-line bg-panel px-2 py-1 text-[13px]"
        data-testid="map-search"
      />
      <div
        id={listId}
        role="listbox"
        aria-label={t('ui.map.searchResults')}
        className={`absolute top-full right-0 left-0 z-30 mt-1 max-h-80 overflow-auto rounded-md border border-line bg-panel py-1 shadow-lg ${
          shown && items.length > 0 ? '' : 'hidden'
        }`}
        data-testid="map-search-results"
      >
        {items.map((n, i) => (
          // The field keeps focus and moves through the options with the arrow keys (aria-activedescendant).
          // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled on the combobox field
          <div
            key={n.id}
            id={optionId(i)}
            role="option"
            tabIndex={-1}
            aria-selected={i === at}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(n)}
            className={`flex cursor-pointer flex-col px-3 py-1 text-[13px] [overflow-wrap:anywhere] ${i === at ? 'bg-work-bg' : ''}`}
            data-testid="map-search-option"
            data-item={n.id}
          >
            <span className="font-medium">{name(n.title, n.kind)}</span>
            {n.path && n.path !== n.title && <span className="text-[12px] text-muted">{n.path}</span>}
          </div>
        ))}
      </div>
      <p className="text-[12px] text-muted" role="status" data-testid="map-search-status">
        {status}
      </p>
    </div>
  );
}
