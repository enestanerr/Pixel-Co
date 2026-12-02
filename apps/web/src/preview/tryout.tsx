// The API try-out (docs/14 §6, decision 0030 item 16): an endpoint of the map, its method, its path
// with the parameters filled in, a body from its sample or `{}`. The engine sends it to the running
// server on 127.0.0.1 and nowhere else; every method other than GET asks "Bu istek veriyi
// değiştirebilir." first, each time, and only then goes with `confirm: true`. The answer is shown
// and not kept.
import { TRY_METHODS, TRY_RESPONSE_MAX, type TryEndpoint, type TryRequest, type TryResponse } from '@seyir/core';
import { type FormEvent, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import { formatNumber, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, ScrollBox, ToneIcon } from '../ui.tsx';
import { sendTry } from './data.ts';
import { createTryOut, endpointMethod, formatBody, pathParamNames, type TryForm, takesBody } from './model.ts';

const CUSTOM = '';

const endpointKey = (e: TryEndpoint) => `${e.method} ${e.path}`;

function formFor(e: TryEndpoint | undefined): TryForm {
  return {
    method: endpointMethod(e),
    template: e?.path ?? '/',
    params: {},
    body: e?.sample ?? '{}',
  };
}

type Shown =
  | { state: 'idle' }
  | { state: 'sending' }
  | { state: 'done'; answer: TryResponse }
  | { state: 'failed'; why: string };

export function TryOutCard({
  projectId,
  endpoints,
  origin,
}: {
  projectId: string;
  endpoints: readonly TryEndpoint[];
  /** The running server's origin; the try-out waits until there is one. */
  origin: string | undefined;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const [key, setKey] = useState(endpoints[0] ? endpointKey(endpoints[0]) : CUSTOM);
  const endpoint = endpoints.find((e) => endpointKey(e) === key);
  const [form, setForm] = useState<TryForm>(() => formFor(endpoint));
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [shown, setShown] = useState<Shown>({ state: 'idle' });
  const names = useMemo(() => pathParamNames(form.template), [form.template]);
  const langNow = useRef(lang);
  langNow.current = lang;
  // One controller for the card: it holds a request until the person confirms it.
  const tryOut = useRef(createTryOut((r: TryRequest) => sendTry(projectId, r, langNow.current)));

  const pick = (k: string) => {
    setKey(k);
    setForm(formFor(endpoints.find((e) => endpointKey(e) === k)));
    setAsking(false);
    setProblem(undefined);
    tryOut.current.cancel();
  };
  const change = (patch: Partial<TryForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setAsking(false);
    tryOut.current.cancel();
  };

  const follow = (answer: Promise<TryResponse>) => {
    setShown({ state: 'sending' });
    answer
      .then((a) => setShown({ state: 'done', answer: a }))
      .catch((err: unknown) => {
        const noServer = err instanceof ApiError && err.status === 409 && err.detail === 'no-server';
        setShown({ state: 'failed', why: t(noServer ? 'ui.preview.try.noServer' : 'ui.preview.try.failed') });
      });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setProblem(undefined);
    const step = tryOut.current.submit(form);
    if (step.state === 'sent') follow(step.answer);
    else if (step.state === 'ask') setAsking(true);
    else {
      setProblem(
        t(
          step.reason === 'params'
            ? 'ui.preview.try.needParams'
            : step.reason === 'body'
              ? 'ui.preview.try.tooBig'
              : 'ui.preview.try.badPath',
        ),
      );
    }
  };
  const confirm = () => {
    setAsking(false);
    const answer = tryOut.current.confirm();
    if (answer) follow(answer);
  };
  const cancel = () => {
    setAsking(false);
    tryOut.current.cancel();
  };

  const field = 'rounded-md border border-line bg-panel px-2 py-1';
  return (
    <Card title={t('ui.preview.try.title')} testId="preview-try">
      <div className="flex flex-col gap-3">
        <p className="text-[12px] text-muted" data-testid="try-local">
          {origin ? t('ui.preview.try.local', { origin }) : t('ui.preview.try.noServer')}
        </p>
        {endpoints.length === 0 && (
          <p className="text-[13px] text-muted" data-testid="try-no-endpoints">
            {t('ui.preview.try.none')}
          </p>
        )}
        <form className="flex flex-col gap-2" onSubmit={submit} data-testid="try-form">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">{t('ui.preview.try.endpoint')}</span>
            <select
              className={`${field} font-mono text-[12px]`}
              value={key}
              onChange={(e) => pick(e.target.value)}
              data-testid="try-endpoint"
            >
              {endpoints.map((e) => (
                <option key={endpointKey(e)} value={endpointKey(e)}>
                  {endpointKey(e)}
                </option>
              ))}
              <option value={CUSTOM}>{t('ui.preview.try.custom')}</option>
            </select>
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-muted">{t('ui.preview.try.method')}</span>
              <select
                className={`${field} font-mono text-[12px]`}
                value={form.method}
                onChange={(e) => {
                  const m = TRY_METHODS.find((x) => x === e.target.value);
                  if (m) change({ method: m });
                }}
                data-testid="try-method"
              >
                {TRY_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[12px] text-muted">{t('ui.preview.try.path')}</span>
              <input
                className={`${field} min-w-[10rem] font-mono text-[12px]`}
                value={form.template}
                onChange={(e) => change({ template: e.target.value })}
                spellCheck={false}
                data-testid="try-path"
              />
            </label>
          </div>
          {names.length > 0 && (
            <div className="flex flex-wrap gap-2" data-testid="try-params">
              {names.map((n) => (
                <label key={n} className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] text-muted">{n}</span>
                  <input
                    className={`${field} w-40 font-mono text-[12px]`}
                    value={form.params[n] ?? ''}
                    onChange={(e) => change({ params: { ...form.params, [n]: e.target.value } })}
                    spellCheck={false}
                    data-testid="try-param"
                    data-name={n}
                  />
                </label>
              ))}
            </div>
          )}
          {takesBody(form.method) && (
            <label className="flex flex-col gap-1">
              <span className="text-[12px] text-muted">{t('ui.preview.try.body')}</span>
              <textarea
                className={`${field} min-h-24 font-mono text-[12px]`}
                value={form.body}
                onChange={(e) => change({ body: e.target.value })}
                spellCheck={false}
                data-testid="try-body"
              />
            </label>
          )}
          <div>
            <button
              type="submit"
              className="inline-flex items-center rounded-md border border-transparent bg-work px-2.5 py-1 text-[13px] font-medium text-panel hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!origin || shown.state === 'sending' || asking}
              data-testid="try-send"
            >
              {shown.state === 'sending' ? t('ui.preview.try.sending') : t('ui.preview.try.send')}
            </button>
          </div>
        </form>
        {asking && (
          <div
            className="flex flex-col gap-2 rounded-md border border-wait/40 bg-panel-2 p-2"
            role="alertdialog"
            aria-label={t('ui.preview.try.confirm')}
            data-testid="try-confirm"
          >
            <p className="flex items-start gap-2 text-[13px]">
              <ToneIcon tone="wait" className="mt-[3px]" />
              <span>{t('ui.preview.try.confirm')}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button kind="danger" onClick={confirm} testId="try-confirm-yes">
                {t('ui.preview.try.confirmYes')}
              </Button>
              <Button kind="quiet" onClick={cancel} testId="try-confirm-no">
                {t('ui.preview.cancel')}
              </Button>
            </div>
          </div>
        )}
        {problem && (
          <p className="text-bad" role="alert" data-testid="try-problem">
            {problem}
          </p>
        )}
        {shown.state === 'failed' && (
          <p className="text-bad" role="alert" data-testid="try-failed">
            {shown.why}
          </p>
        )}
        {shown.state === 'done' && <Answer answer={shown.answer} />}
      </div>
    </Card>
  );
}

function Answer({ answer }: { answer: TryResponse }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const tone = answer.status < 400 ? 'good' : answer.status < 500 ? 'wait' : 'bad';
  return (
    <div className="flex flex-col gap-2" data-testid="try-answer">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
        <dt className="text-muted">{t('ui.preview.try.status')}</dt>
        <dd className="flex items-center gap-1.5" data-testid="try-status">
          <ToneIcon tone={tone} />
          <span className="num">{answer.status}</span>
        </dd>
        <dt className="text-muted">{t('ui.preview.try.time')}</dt>
        <dd className="num" data-testid="try-ms">
          {formatNumber(Math.round(answer.ms), lang)} ms
        </dd>
      </dl>
      <p className="text-[12px] font-semibold text-muted">{t('ui.preview.try.response')}</p>
      {answer.body === '' ? (
        <p className="text-muted" data-testid="try-body-empty">
          {t('ui.preview.try.empty')}
        </p>
      ) : (
        <ScrollBox
          label={t('ui.preview.try.response')}
          className="max-h-96 overflow-auto rounded-md border border-line bg-panel-2"
          testId="try-response"
        >
          <pre className="code-text p-2">{formatBody(answer.body, answer.contentType)}</pre>
        </ScrollBox>
      )}
      {answer.truncated && (
        <p className="text-[12px] text-wait" data-testid="try-truncated">
          {t('ui.preview.try.truncated', { max: `${formatNumber(TRY_RESPONSE_MAX / 1024, lang)} KB` })}
        </p>
      )}
      <p className="text-[12px] font-semibold text-muted">{t('ui.preview.try.headers')}</p>
      <dl
        className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-0.5 font-mono text-[12px]"
        data-testid="try-headers"
      >
        {answer.headers.map(([k, v], i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a header may come twice; the order is the answer's
          <div key={i} className="contents">
            <dt className="text-muted break-all">{k}</dt>
            <dd className="break-all">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
