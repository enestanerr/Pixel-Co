// The data card (docs/20 §5, decision 0034): what was recorded stays on this computer, and the person
// can take all of it as a file. The engine makes the file (`POST /api/v1/data/export`); the browser
// saves it where the person chooses. Deleting runs from the command line with the engine stopped, so
// the card names that only in the expert voice, where commands are shown; the desktop app has no
// command of its own, so there it names npx.
import { brand, DATA_EXPORT_PATH, DATA_FILE_NAME } from '@seyir/core';
import { useState } from 'react';
import { requestDownload } from '../api.ts';
import { saveBlob } from '../control-data.ts';
import { inDesktop, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card } from '../ui.tsx';

const DISPOSITION = /filename="?([^";]{1,120})"?/i;

/** The engine's name for the file when it is one of its own, else a plain one. */
function fileName(disposition: string | null): string {
  const name = disposition ? DISPOSITION.exec(disposition)?.[1]?.trim() : undefined;
  return name && DATA_FILE_NAME.test(name) ? name : `${brand.cli}-data.json`;
}

export function DataCard() {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'failed' } | { kind: 'done'; file: string }>({
    kind: 'idle',
  });

  const exportAll = () => {
    setState({ kind: 'busy' });
    requestDownload(DATA_EXPORT_PATH, {}, 'application/json')
      .then((file) => {
        const name = fileName(file.disposition);
        saveBlob(file.blob, name);
        setState({ kind: 'done', file: name });
      })
      .catch(() => setState({ kind: 'failed' }));
  };

  return (
    <Card title={t('ui.records.title')} testId="data-card">
      <p>{t('ui.records.body')}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button onClick={exportAll} disabled={state.kind === 'busy'} testId="data-export">
          {state.kind === 'busy' ? t('ui.records.exporting') : t('ui.records.export')}
        </Button>
        {state.kind === 'done' && (
          <span className="text-muted" role="status" data-testid="data-export-done">
            {t('ui.records.exported', { file: state.file })}
          </span>
        )}
        {state.kind === 'failed' && (
          <span className="text-bad" role="alert" data-testid="data-export-failed">
            {t('ui.records.failed', { app: brand.name, cli: brand.cli })}
          </span>
        )}
      </div>
      {voice === 'expert' && (
        <p className="mt-2 text-[12px] text-muted" data-testid="data-delete-how">
          {t(inDesktop() ? 'ui.records.delete.desktop' : 'ui.records.delete', { app: brand.name, cli: brand.cli })}
        </p>
      )}
    </Card>
  );
}
