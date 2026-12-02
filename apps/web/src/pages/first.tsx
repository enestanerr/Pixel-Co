// First run (docs/17 §6): language and voice, the history read in, the offer to watch live, and,
// when no session was found, the recorded demo. Every step can be left; nothing is written to the
// agent's settings without the wizard's approve button.
import type { ImportResult, Voice } from '@seyir/core';
import { useEffect, useState } from 'react';
import { importHistory, keys, queryClient, useProjects } from '../data.ts';
import { useT } from '../i18n.ts';
import { navigate } from '../router.ts';
import { markFirstRunDone, useUi } from '../store.ts';
import { Button, Segmented } from '../ui.tsx';
import { SetupWizard } from './connection.tsx';
import { DemoButton } from './projects.tsx';

type Step = 'voice' | 'import' | 'live' | 'end';

function finish(): void {
  markFirstRunDone();
  navigate({ page: 'projects' }, true);
}

function VoiceStep({ next }: { next: () => void }) {
  const t = useT();
  const { lang, setLang, setVoice } = useUi();
  const pick = (voice: Voice) => {
    setVoice(voice);
    next();
  };
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={t('ui.top.lang')}
        value={lang}
        onChange={setLang}
        options={[
          { value: 'tr', label: t('common.lang.tr') },
          { value: 'en', label: t('common.lang.en') },
        ]}
        testId="first-lang"
      />
      <h2 className="text-lg font-semibold">{t('ui.first.codeQuestion')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          className="rounded-lg border border-line bg-panel p-4 text-left hover:border-work"
          onClick={() => pick('simple')}
          data-testid="first-simple"
        >
          <span className="block font-semibold">{t('ui.first.noCode')}</span>
          <span className="text-muted">{t('ui.first.simpleWhat')}</span>
        </button>
        <button
          type="button"
          className="rounded-lg border border-line bg-panel p-4 text-left hover:border-work"
          onClick={() => pick('expert')}
          data-testid="first-expert"
        >
          <span className="block font-semibold">{t('ui.first.yesCode')}</span>
          <span className="text-muted">{t('ui.first.expertWhat')}</span>
        </button>
      </div>
      <p className="text-[12px] text-muted">{t('ui.first.changeLater')}</p>
    </div>
  );
}

function ImportStep({ next }: { next: (found: number) => void }) {
  const t = useT();
  const projects = useProjects();
  const [result, setResult] = useState<ImportResult>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    // Each attempt reads the history again; the retry button starts one.
    void attempt;
    importHistory()
      .then((r) => {
        if (!live) return;
        setResult(r);
        void queryClient.invalidateQueries({ queryKey: keys.projects });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  const projectCount = projects.data?.items.length ?? 0;
  return (
    <div className="flex flex-col gap-3" data-testid="first-import">
      <h2 className="text-lg font-semibold">{t('ui.first.importTitle')}</h2>
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-bad" role="alert">
            {t('ui.first.importFailed')}
          </p>
          <Button
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
            testId="first-import-retry"
          >
            {t('ui.first.importRetry')}
          </Button>
        </div>
      ) : !result ? (
        <div className="flex flex-col gap-2" role="status">
          <p>{t('ui.first.importing')}</p>
          <div className="pixel-bar h-3 w-full overflow-hidden">
            <div className="pixel-bar-fill line-in h-full w-1/3 bg-work" />
          </div>
        </div>
      ) : (
        <p role="status" data-testid="first-import-result">
          {t('ui.first.found', { projects: projectCount, sessions: result.sessions })}
        </p>
      )}
      <div>
        <Button
          kind="primary"
          disabled={!result && !failed}
          onClick={() => next(Math.max(result?.sessions ?? 0, projectCount))}
          testId="first-import-next"
        >
          {t('ui.first.next')}
        </Button>
      </div>
    </div>
  );
}

function LiveStep({ next }: { next: () => void }) {
  const t = useT();
  const [wizard, setWizard] = useState(false);
  return (
    <div className="flex flex-col gap-3" data-testid="first-live">
      <h2 className="text-lg font-semibold">{t('ui.first.liveQuestion')}</h2>
      {wizard ? (
        <>
          <SetupWizard kind="setup" onDone={(wrote) => (wrote ? undefined : setWizard(false))} />
          <div>
            <Button onClick={next} testId="first-live-next">
              {t('ui.first.next')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted">{t('ui.first.liveWhat')}</p>
          <div className="flex flex-wrap gap-2">
            <Button kind="primary" onClick={() => setWizard(true)} testId="first-live-yes">
              {t('ui.first.liveYes')}
            </Button>
            <Button kind="quiet" onClick={next} testId="first-live-later">
              {t('ui.first.liveLater')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function EndStep({ found }: { found: number }) {
  const t = useT();
  if (found > 0) {
    return (
      <div className="flex flex-col gap-3" data-testid="first-end">
        <h2 className="text-lg font-semibold">{t('ui.first.ready')}</h2>
        <div>
          <Button kind="primary" onClick={finish} testId="first-finish">
            {t('ui.first.open')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="first-end">
      <h2 className="text-lg font-semibold">{t('ui.projects.empty')}</h2>
      <p className="text-muted">{t('ui.demo.body')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <DemoButton testId="first-demo" onStart={markFirstRunDone} />
        <Button kind="quiet" onClick={finish} testId="first-finish">
          {t('ui.first.skip')}
        </Button>
      </div>
    </div>
  );
}

export function FirstRunPage() {
  const t = useT();
  const [step, setStep] = useState<Step>('voice');
  const [found, setFound] = useState(0);
  const order: Step[] = ['voice', 'import', 'live', 'end'];
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12" data-testid="first-run">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-muted" data-testid="first-step">
          {t('ui.first.step', { n: order.indexOf(step) + 1, total: order.length })}
        </p>
        <Button kind="quiet" onClick={finish} testId="first-leave">
          {t('ui.first.leave')}
        </Button>
      </div>
      {step === 'voice' && <VoiceStep next={() => setStep('import')} />}
      {step === 'import' && (
        <ImportStep
          next={(n) => {
            setFound(n);
            setStep('live');
          }}
        />
      )}
      {step === 'live' && <LiveStep next={() => setStep('end')} />}
      {step === 'end' && <EndStep found={found} />}
    </main>
  );
}
