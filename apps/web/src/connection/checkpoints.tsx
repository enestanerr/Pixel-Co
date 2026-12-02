// Taking checkpoints by itself (docs/15 §4, decision 0031 item 13): off at the start; on, one is kept
// at every finished plan step and at every session end. The switch shows what the engine keeps.
import { useState } from 'react';
import { patchSettings, useSettings } from '../data.ts';
import { useT } from '../i18n.ts';
import { Button, Card, ToneIcon } from '../ui.tsx';

export function CheckpointsCard() {
  const t = useT();
  const settings = useSettings();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const on = settings.data?.checkpoints.auto;
  const save = (auto: boolean) => {
    setSaving(true);
    setFailed(false);
    patchSettings({ checkpoints: { auto } })
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };
  return (
    <Card title={t('ui.checkpoint.auto.title')} testId="checkpoints-auto">
      <div className="flex flex-col gap-2" data-on={on === undefined ? undefined : on ? 'true' : 'false'}>
        <p className="text-[13px]">{t('ui.checkpoint.auto.text')}</p>
        {settings.isError ? (
          <p className="text-bad">{t('ui.error.load')}</p>
        ) : on === undefined ? (
          <p className="text-muted">{t('ui.loading')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-[13px]" data-testid="checkpoints-auto-state">
              <ToneIcon tone={on ? 'good' : 'info'} />
              {t(on ? 'ui.checkpoint.auto.on' : 'ui.checkpoint.auto.off')}
            </span>
            <Button onClick={() => save(!on)} disabled={saving} testId="checkpoints-auto-toggle">
              {t(on ? 'ui.checkpoint.auto.turnOff' : 'ui.checkpoint.auto.turnOn')}
            </Button>
          </div>
        )}
        {failed && (
          <p className="text-bad" role="alert" data-testid="checkpoints-auto-failed">
            {t('ui.checkpoint.auto.failed')}
          </p>
        )}
      </div>
    </Card>
  );
}
