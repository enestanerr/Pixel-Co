// The page list (docs/14 §3–§4, docs/17 §5): the frame's quick list from the pages to shoot and
// the map's pages, and the pages to shoot besides the root, which the person edits (at most
// SHOT_PAGES_MAX). The choice goes to the engine's own settings, never into the project.
import { type PreviewStatus, SHOT_PAGES_MAX } from '@seyir/core';
import { type FormEvent, useState } from 'react';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, ToneIcon } from '../ui.tsx';
import { savePages } from './data.ts';
import { isPagePath, pagesToSave, quickPages } from './model.ts';

function PagesEditor({
  projectId,
  status,
  onClose,
}: {
  projectId: string;
  status: PreviewStatus;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const [chosen, setChosen] = useState<string[]>(() => status.pages.map((p) => p.path));
  const [extra, setExtra] = useState('');
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const offered = quickPages(status.pages, [...status.mapPages, ...chosen]).filter((p) => p !== '/');
  const full = chosen.length >= SHOT_PAGES_MAX;

  const toggle = (path: string, on: boolean) => {
    setProblem(undefined);
    setChosen((c) =>
      on ? (c.includes(path) || c.length >= SHOT_PAGES_MAX ? c : [...c, path]) : c.filter((x) => x !== path),
    );
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const path = extra.trim();
    if (!isPagePath(path) || path === '/') {
      setProblem(t('ui.preview.pages.badPath'));
      return;
    }
    if (!chosen.includes(path) && full) {
      setProblem(t('ui.preview.pages.full', { max: SHOT_PAGES_MAX }));
      return;
    }
    toggle(path, true);
    setExtra('');
  };
  const save = () => {
    setSaving(true);
    setProblem(undefined);
    savePages(projectId, pagesToSave(chosen), lang)
      .then(onClose)
      .catch(() => setProblem(t('ui.preview.pages.failed')))
      .finally(() => setSaving(false));
  };

  return (
    <div className="flex flex-col gap-2" data-testid="preview-pages-editor">
      <ul className="flex flex-col gap-1">
        {offered.map((path) => {
          const on = chosen.includes(path);
          return (
            <li key={path}>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={on}
                  disabled={!on && full}
                  onChange={(e) => toggle(path, e.target.checked)}
                  data-testid="preview-pages-pick"
                  data-path={path}
                />
                <span className="font-mono text-[12px] break-all">{path}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <form className="flex flex-wrap items-center gap-2" onSubmit={add}>
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span className="text-[12px] text-muted">{t('ui.preview.pages.addLabel')}</span>
          <input
            className="min-w-[6rem] flex-1 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[12px]"
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            spellCheck={false}
            data-testid="preview-pages-new"
          />
        </label>
        <button
          type="submit"
          className="inline-flex items-center rounded-md border border-line bg-panel px-2.5 py-1 text-[13px] font-medium hover:bg-panel-2"
          data-testid="preview-pages-add"
        >
          {t('ui.preview.pages.add')}
        </button>
      </form>
      {full && <p className="text-[12px] text-muted">{t('ui.preview.pages.full', { max: SHOT_PAGES_MAX })}</p>}
      {problem && (
        <p className="text-bad" role="alert" data-testid="preview-pages-problem">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button kind="primary" onClick={save} disabled={saving} testId="preview-pages-save">
          {t('ui.preview.pages.save')}
        </Button>
        <Button kind="quiet" onClick={onClose} disabled={saving} testId="preview-pages-cancel">
          {t('ui.preview.cancel')}
        </Button>
      </div>
    </div>
  );
}

export function PagesCard({
  projectId,
  status,
  canGo,
  onGo,
}: {
  projectId: string;
  status: PreviewStatus;
  canGo: boolean;
  onGo: (path: string) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const quick = quickPages(status.pages, status.mapPages);
  return (
    <Card title={t('ui.preview.pages.title')} testId="preview-pages">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-[12px] font-semibold text-muted">{t('ui.preview.pages.quick')}</p>
          <ul className="flex flex-wrap gap-1.5" data-testid="preview-quick">
            {quick.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  className="rounded-md border border-line px-2 py-0.5 font-mono text-[12px] break-all hover:bg-panel-2 disabled:opacity-50"
                  onClick={() => onGo(path)}
                  disabled={!canGo}
                  data-testid="preview-quick-page"
                  data-path={path}
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
          {status.mapPages.length === 0 && (
            <p className="text-[12px] text-muted" data-testid="preview-quick-none">
              {t('ui.preview.pages.none')}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-[12px] font-semibold text-muted">{t('ui.preview.pages.shoot')}</p>
          <p className="text-[12px] text-muted">{t('ui.preview.pages.root', { max: SHOT_PAGES_MAX })}</p>
          {editing ? (
            <PagesEditor projectId={projectId} status={status} onClose={() => setEditing(false)} />
          ) : (
            <>
              <ul className="flex flex-col gap-1" data-testid="preview-shoot-list">
                {status.pages.map((p) => (
                  <li key={p.path} className="flex flex-wrap items-center gap-2" data-testid="preview-shoot-page">
                    <ToneIcon tone="info" />
                    <span className="font-mono text-[12px] break-all">{p.path}</span>
                    <span className="text-[12px] text-muted">{t(`ui.preview.pages.from.${p.from}`)}</span>
                  </li>
                ))}
              </ul>
              <div>
                <Button onClick={() => setEditing(true)} testId="preview-pages-edit">
                  {t('ui.preview.pages.edit')}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
