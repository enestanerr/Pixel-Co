// The list lenses (docs/10 §6–8, docs/17 §3): libraries, environment variables, endpoints, model
// calls, the interface and the tests, each a table with its own columns. In the simple voice an
// item's name carries its role ("GET /api/notes — sunucu ucu") and the technical columns are left
// out. Every name selects its item for the side panel. Values of variables are never shown: the
// map holds names only. An empty list never just says "none" (docs/10 §10, İ-05): where the lens
// has no detector for a stack or language of the project it says so, otherwise that it looked and
// found none; under a list that has rows the same line names what it could not read.
import {
  type ApiLens,
  type EnvLens,
  formatList,
  LAYER_IDS,
  type LensNotRead,
  type LibrariesLens,
  type ModelLens,
  type TestsLens,
  type UiLens,
} from '@seyir/core';
import type { ReactNode } from 'react';
import { stamp, useT } from '../i18n.ts';
import type { TableId } from '../router.ts';
import { useUi } from '../store.ts';
import { Card, Empty, ToneIcon } from '../ui.tsx';
import { Chip, ItemButton, Path, useItemName, useNum, Where } from './common.tsx';
import { type Column, LensTable } from './table.tsx';

/**
 * What the lens's detectors cannot read in this project, in words: "Şunları okuyan bir
 * dedektörüm yok: go (5 dosya)." (the simple voice says it without the technical words). Under a
 * list with rows it adds that the list holds nothing from them; as an empty list's message, that
 * empty does not mean there is nothing there. Nothing unread: nothing.
 */
export function NotRead({
  entries,
  empty,
  prefix,
}: {
  entries: readonly LensNotRead[] | undefined;
  empty: boolean;
  prefix: TableId;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const num = useNum();
  if (!entries || entries.length === 0) return null;
  const list = formatList(
    entries.map((e) =>
      e.files === undefined ? e.what : t('ui.lens.notRead.files', { what: e.what, count: num(e.files) }),
    ),
    lang,
  );
  return (
    <p
      className={`flex items-start gap-2 text-[13px] text-wait ${empty ? 'py-2' : 'mt-2'}`}
      data-testid={`${prefix}-not-read`}
      data-empty={empty ? 'true' : 'false'}
    >
      <ToneIcon tone="wait" className="mt-[3px]" />
      <span className="[overflow-wrap:anywhere]">
        {t(`ui.lens.notRead.${voice}`, { list })} {t(empty ? 'ui.lens.notRead.empty' : 'ui.lens.notRead.partial')}
      </span>
    </p>
  );
}

/** An empty lens list: no detector for what the project holds, or "I looked and found none". */
export function LensEmpty({
  notRead,
  prefix,
  children,
}: {
  notRead: readonly LensNotRead[] | undefined;
  prefix: TableId;
  children: ReactNode;
}) {
  if (notRead && notRead.length > 0) return <NotRead entries={notRead} empty prefix={prefix} />;
  return <Empty testId={`${prefix}-empty`}>{children}</Empty>;
}

/** The line under a list with rows that names what the lens could not read. */
export function NotReadUnder({
  notRead,
  rows,
  prefix,
}: {
  notRead: readonly LensNotRead[] | undefined;
  rows: number;
  prefix: TableId;
}) {
  return rows > 0 ? <NotRead entries={notRead} empty={false} prefix={prefix} /> : null;
}

type Lib = LibrariesLens['items'][number];

export function Libraries({ view }: { view: LibrariesLens }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const unused = view.items.filter((l) => l.unused).length;
  const count = (
    <span className="text-[12px] text-muted" data-testid="lib-count">
      {t('ui.lib.count', { count: num(view.items.length), unused: num(unused) })}
    </span>
  );
  const columns: Column<Lib>[] = [
    {
      id: 'name',
      label: t('ui.lib.name'),
      sort: (l) => l.name,
      cell: (l) => (
        <>
          <ItemButton id={l.id} testId="lib-name">
            {l.name}
          </ItemButton>
          <span className="ml-1.5 text-[11px] text-muted">{l.ecosystem}</span>
          {(l.dev || l.unused) && (
            <span className="mt-0.5 flex flex-wrap gap-1">
              {l.dev && <Chip>{t('ui.lib.dev')}</Chip>}
              {l.unused && <Chip tone="wait">{t('ui.lib.unused')}</Chip>}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'version',
      label: t('ui.lib.version'),
      sort: (l) => l.version,
      cell: (l) => (
        <>
          <span className="num" data-testid="lib-version">
            {l.version}
          </span>
          <span className="block text-[11px] text-muted">{t(l.exact ? 'ui.lib.exact' : 'ui.lib.range')}</span>
        </>
      ),
    },
    {
      id: 'layer',
      label: t('ui.lib.layer'),
      sort: (l) => t(`ui.layer.${l.layer}`),
      cell: (l) => t(`ui.layer.${l.layer}`),
    },
    {
      id: 'used',
      label: t('ui.lib.used'),
      align: 'right',
      sort: (l) => l.usedIn,
      testId: 'lib-used',
      cell: (l) =>
        l.usedIn === undefined ? (
          <span className="text-muted">{t('ui.lib.notRead')}</span>
        ) : (
          <span className="num">{num(l.usedIn)}</span>
        ),
    },
    {
      id: 'purpose',
      label: t('ui.lib.purpose'),
      testId: 'lib-purpose',
      cell: (l) => (l.purpose ? l.purpose[lang] : <span className="text-muted">—</span>),
    },
  ];
  return (
    <Card title={t('ui.lens.libraries')} testId="lens-libraries-view" aside={count}>
      <LensTable
        rows={view.items}
        columns={columns}
        rowKey={(l) => l.id}
        rowItem={(l) => l.id}
        text={(l) => `${l.name} ${l.ecosystem} ${l.version} ${l.purpose?.[lang] ?? ''}`}
        caption={t('ui.lens.libraries')}
        prefix="lib"
        empty={
          <LensEmpty notRead={view.notRead} prefix="lib">
            {t('ui.lib.none')}
          </LensEmpty>
        }
      />
      <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="lib" />
    </Card>
  );
}

type EnvRow = EnvLens['items'][number];

export function Env({ view }: { view: EnvLens }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const lists = [
    { id: 'missing', names: view.missingFromExample, text: 'ui.env.missing', tone: 'wait' },
    { id: 'unused', names: view.unusedInCode, text: 'ui.env.unused', tone: 'info' },
    { id: 'exposed', names: view.exposedSecrets, text: 'ui.env.exposed', tone: 'risk' },
  ] as const;
  const columns: Column<EnvRow>[] = [
    {
      id: 'name',
      label: t('ui.env.name'),
      sort: (v) => v.name,
      cell: (v) => (
        <ItemButton id={v.id} testId="env-name" className="font-mono">
          {v.name}
        </ItemButton>
      ),
    },
    {
      id: 'used',
      label: t('ui.env.used'),
      sort: (v) => v.usedIn.length,
      cell: (v) =>
        v.usedIn.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <ul data-testid="env-used">
            {v.usedIn.map((u) => (
              <li key={`${u.path}:${u.line}`}>
                <Where path={u.path} line={u.line} />
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: 'declared',
      label: t('ui.env.declared'),
      sort: (v) => v.declaredIn.length,
      cell: (v) =>
        v.declaredIn.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <ul data-testid="env-declared">
            {v.declaredIn.map((d) => (
              <li key={`${d.path}:${d.line}`}>
                <Where path={d.path} line={d.line} />{' '}
                <span className="text-muted">({t(`ui.env.source.${d.source}`)})</span>
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: 'flags',
      label: t('ui.env.flags'),
      cell: (v) => (
        <span className="flex flex-wrap gap-1" data-testid="env-flags">
          {v.hasDefault && <Chip>{t('ui.env.default')}</Chip>}
          {v.clientExposed && <Chip tone={v.secretLike ? 'risk' : undefined}>{t('ui.env.client')}</Chip>}
          {v.secretLike && <Chip>{t('ui.env.secret')}</Chip>}
        </span>
      ),
    },
  ];
  return (
    <Card title={t('ui.lens.env')} testId="lens-env-view">
      <p className="mb-2 text-[13px] text-muted" data-testid="env-values-note">
        {t('ui.env.values')}
      </p>
      {lists
        .filter((l) => l.names.length > 0)
        .map((l) => (
          <p
            key={l.id}
            className={`mb-1 flex items-start gap-2 text-[13px] ${l.tone === 'risk' ? 'text-bad' : l.tone === 'wait' ? 'text-wait' : ''}`}
            data-testid={`env-${l.id}`}
          >
            <ToneIcon tone={l.tone} className="mt-[3px]" />
            <span className="[overflow-wrap:anywhere]">{t(l.text, { names: formatList(l.names, lang) })}</span>
          </p>
        ))}
      <LensTable
        rows={view.items}
        columns={columns}
        rowKey={(v) => v.id}
        rowItem={(v) => v.id}
        text={(v) => `${v.name} ${v.usedIn.map((u) => u.path).join(' ')} ${v.declaredIn.map((d) => d.path).join(' ')}`}
        caption={t('ui.lens.env')}
        prefix="env"
        empty={
          <LensEmpty notRead={view.notRead} prefix="env">
            {t('ui.env.none')}
          </LensEmpty>
        }
      />
      <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="env" />
    </Card>
  );
}

type Endpoint = ApiLens['items'][number];

export function Api({ view }: { view: ApiLens }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const name = useItemName();
  const count = (
    <span className="text-[12px] text-muted" data-testid="api-count">
      {t('ui.api.count', { count: num(view.items.length) })}
    </span>
  );
  const columns: Column<Endpoint>[] = [
    {
      id: 'endpoint',
      label: t('ui.api.endpoint'),
      sort: (e) => `${e.path} ${e.method}`,
      cell: (e) => (
        <ItemButton id={e.id} testId="api-endpoint">
          {name(`${e.method} ${e.path}`, 'endpoint')}
        </ItemButton>
      ),
    },
    {
      id: 'handler',
      label: t('ui.api.handler'),
      expert: true,
      sort: (e) => e.handler,
      testId: 'api-handler',
      cell: (e) => <code className="font-mono text-[12px]">{e.handler}</code>,
    },
    {
      id: 'file',
      label: t('ui.api.file'),
      expert: true,
      sort: (e) => e.file,
      testId: 'api-file',
      cell: (e) => <Where path={e.file} line={e.line} />,
    },
    {
      id: 'params',
      label: t('ui.api.params'),
      expert: true,
      sort: (e) => e.params.length,
      cell: (e) =>
        e.params.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <code className="font-mono">{e.params.join(', ')}</code>
        ),
    },
    { id: 'framework', label: t('ui.api.framework'), expert: true, sort: (e) => e.framework, cell: (e) => e.framework },
    {
      id: 'auth',
      label: t('ui.api.auth'),
      expert: true,
      testId: 'api-auth',
      cell: (e) =>
        e.auth === undefined ? (
          <span className="text-muted">{t('ui.api.auth.unknown')}</span>
        ) : (
          <Chip tone={e.auth === 'no' ? 'wait' : e.auth === 'yes' ? 'good' : undefined}>
            {t(`ui.api.auth.${e.auth}`)}
          </Chip>
        ),
    },
    {
      id: 'data',
      label: t('ui.api.data'),
      sort: (e) => e.reads.length + e.writes.length,
      testId: 'api-data',
      cell: (e) =>
        e.reads.length + e.writes.length === 0 ? (
          <span className="text-muted">{t('ui.api.noData')}</span>
        ) : (
          <span className="flex flex-col">
            {e.reads.length > 0 && (
              <span>
                {t('ui.api.reads', {
                  list: formatList(
                    e.reads.map((r) => r.title),
                    lang,
                  ),
                })}
              </span>
            )}
            {e.writes.length > 0 && (
              <span>
                {t('ui.api.writes', {
                  list: formatList(
                    e.writes.map((r) => r.title),
                    lang,
                  ),
                })}
              </span>
            )}
          </span>
        ),
    },
    {
      id: 'tests',
      label: t('ui.api.tests'),
      sort: (e) => e.tests.length,
      testId: 'api-tests',
      cell: (e) =>
        e.tests.length > 0 ? (
          <Chip tone="good">{t('ui.api.tested', { count: num(e.tests.length) })}</Chip>
        ) : (
          <Chip tone="wait">{t('ui.api.untested')}</Chip>
        ),
    },
  ];
  return (
    <Card title={t('ui.lens.api')} testId="lens-api-view" aside={count}>
      <LensTable
        rows={view.items}
        columns={columns}
        rowKey={(e) => e.id}
        rowItem={(e) => e.id}
        text={(e) => `${e.method} ${e.path} ${e.handler} ${e.file} ${e.framework}`}
        caption={t('ui.lens.api')}
        prefix="api"
        empty={
          <LensEmpty notRead={view.notRead} prefix="api">
            {t('ui.api.none')}
          </LensEmpty>
        }
      />
      <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="api" />
    </Card>
  );
}

type Call = ModelLens['items'][number];
type Prompt = ModelLens['prompts'][number];

export function Model({ view }: { view: ModelLens }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const name = useItemName();
  const calls: Column<Call>[] = [
    {
      id: 'call',
      label: t('ui.model.call'),
      sort: (c) => c.call,
      cell: (c) => (
        <ItemButton id={c.id} testId="model-call">
          {name(c.call, 'model-call')}
        </ItemButton>
      ),
    },
    {
      id: 'provider',
      label: t('ui.model.provider'),
      sort: (c) => c.provider,
      testId: 'model-provider',
      cell: (c) => c.provider,
    },
    {
      id: 'model',
      label: t('ui.model.model'),
      sort: (c) => c.model,
      testId: 'model-model',
      cell: (c) =>
        c.model === undefined ? (
          <span className="text-muted">{t('ui.model.unnamed')}</span>
        ) : (
          <code className="font-mono">{c.model}</code>
        ),
    },
    {
      id: 'file',
      label: t('ui.api.file'),
      expert: true,
      sort: (c) => c.file,
      cell: (c) => <Where path={c.file} line={c.line} />,
    },
    {
      id: 'endpoints',
      label: t('ui.model.endpoints'),
      sort: (c) => c.endpointsTotal,
      testId: 'model-endpoints',
      cell: (c) =>
        c.endpoints.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <span className="flex flex-col">
            {c.endpoints.map((e) => (
              <span key={e.id}>
                <ItemButton id={e.id} testId="model-endpoint" className="font-normal">
                  {e.title}
                </ItemButton>
              </span>
            ))}
            {c.endpointsTotal > c.endpoints.length && (
              <span className="text-[12px] text-muted" data-testid="model-endpoints-more">
                {t('ui.model.moreEndpoints', { count: num(c.endpointsTotal - c.endpoints.length) })}
              </span>
            )}
          </span>
        ),
    },
    {
      id: 'keys',
      label: t('ui.model.keys'),
      testId: 'model-keys',
      cell: (c) =>
        c.keys.length === 0 ? (
          <span className="text-muted">—</span>
        ) : (
          <span className="flex flex-col gap-0.5">
            {c.keys.map((k) => (
              <span key={k.name} className="flex flex-wrap items-center gap-1">
                <code className="font-mono">{k.name}</code>
                {k.clientExposed && <Chip tone="risk">{t('ui.model.exposed')}</Chip>}
              </span>
            ))}
          </span>
        ),
    },
    {
      id: 'flags',
      label: t('ui.env.flags'),
      expert: true,
      cell: (c) => (
        <span className="flex flex-wrap gap-1">
          {c.streaming && <Chip>{t('ui.model.streaming')}</Chip>}
          {c.tools && <Chip>{t('ui.model.tools')}</Chip>}
        </span>
      ),
    },
  ];
  const prompts: Column<Prompt>[] = [
    {
      id: 'title',
      label: t('ui.model.prompts'),
      sort: (p) => p.title,
      cell: (p) => (
        <ItemButton id={p.id} testId="prompt-title">
          {name(p.title, 'prompt-file')}
        </ItemButton>
      ),
    },
    { id: 'file', label: t('ui.api.file'), sort: (p) => p.file, cell: (p) => <Where path={p.file} line={p.line} /> },
    { id: 'format', label: t('ui.model.format'), expert: true, sort: (p) => p.format, cell: (p) => p.format },
    { id: 'reason', label: t('ui.model.reason'), expert: true, cell: (p) => p.reason },
    {
      id: 'used',
      label: t('ui.model.usedBy'),
      align: 'right',
      sort: (p) => p.usedBy,
      cell: (p) => <span className="num">{num(p.usedBy)}</span>,
    },
  ];
  const count = (
    <span className="text-[12px] text-muted" data-testid="model-count">
      {t('ui.model.count', { count: num(view.items.length) })}
    </span>
  );
  return (
    <div className="flex flex-col gap-3" data-testid="lens-model-view">
      <Card title={t('ui.model.calls')} testId="model-calls" aside={count}>
        <p className="mb-2 text-[13px] text-muted" data-testid="model-keys-note">
          {t('ui.model.keysNote')}
        </p>
        <LensTable
          rows={view.items}
          columns={calls}
          rowKey={(c) => c.id}
          rowItem={(c) => c.id}
          text={(c) => `${c.call} ${c.provider} ${c.sdk} ${c.model ?? ''} ${c.file}`}
          caption={t('ui.model.calls')}
          prefix="model"
          empty={
            <LensEmpty notRead={view.notRead} prefix="model">
              {t('ui.model.none')}
            </LensEmpty>
          }
        />
        <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="model" />
      </Card>
      <Card title={t('ui.model.prompts')} testId="model-prompts">
        <LensTable
          rows={view.prompts}
          columns={prompts}
          rowKey={(p) => p.id}
          rowItem={(p) => p.id}
          text={(p) => `${p.title} ${p.file} ${p.format}`}
          caption={t('ui.model.prompts')}
          prefix="prompt"
          empty={<Empty testId="prompt-empty">{t('ui.model.noPrompts')}</Empty>}
        />
      </Card>
      <Card title={t('ui.model.names')} testId="model-names">
        {view.models.length === 0 ? (
          <Empty testId="model-names-empty">{t('ui.model.noNames')}</Empty>
        ) : (
          <ul className="flex flex-col gap-1 text-[13px]" data-testid="model-names-list">
            {view.models.map((m) => (
              <li key={m.name} className="[overflow-wrap:anywhere]">
                <code className="font-mono font-medium">{m.name}</code>{' '}
                <span className="text-muted">
                  <Path text={formatList(m.files, lang)} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

type PageRow = UiLens['pages'][number];

export function Interface({ view }: { view: UiLens }) {
  const t = useT();
  const num = useNum();
  const name = useItemName();
  const pages: Column<PageRow>[] = [
    {
      id: 'route',
      label: t('ui.uil.route'),
      sort: (p) => p.route,
      cell: (p) => (
        <ItemButton id={p.id} testId="page-route">
          {name(p.route, 'page')}
        </ItemButton>
      ),
    },
    { id: 'framework', label: t('ui.api.framework'), expert: true, sort: (p) => p.framework, cell: (p) => p.framework },
    {
      id: 'file',
      label: t('ui.api.file'),
      sort: (p) => p.file,
      testId: 'page-file',
      cell: (p) => <Where path={p.file} line={p.line} />,
    },
  ];
  const more = view.componentsTotal - view.components.length;
  return (
    <div className="flex flex-col gap-3" data-testid="lens-ui-view">
      <Card title={t('ui.uil.pages')} testId="ui-pages">
        <LensTable
          rows={view.pages}
          columns={pages}
          rowKey={(p) => p.id}
          rowItem={(p) => p.id}
          text={(p) => `${p.route} ${p.file} ${p.framework}`}
          caption={t('ui.uil.pages')}
          prefix="page"
          empty={
            <LensEmpty notRead={view.notRead} prefix="page">
              {t('ui.uil.noPages')}
            </LensEmpty>
          }
        />
        <NotReadUnder notRead={view.notRead} rows={view.pages.length} prefix="page" />
      </Card>
      <Card title={t('ui.uil.dev')} testId="ui-dev">
        {view.devServers.length === 0 ? (
          <Empty testId="ui-dev-empty">{t('ui.uil.noDev')}</Empty>
        ) : (
          <ul className="flex flex-col gap-1.5 text-[13px]" data-testid="ui-dev-list">
            {view.devServers.map((c) => (
              <li key={`${c.evidence.path}:${c.evidence.line}:${c.command}`} className="flex flex-col">
                <span className="flex flex-wrap items-center gap-x-2">
                  <code className="font-mono [overflow-wrap:anywhere]">{c.command}</code>
                  {c.port !== undefined && <Chip>{t('ui.uil.port', { port: c.port })}</Chip>}
                </span>
                <span className="text-[12px] text-muted [overflow-wrap:anywhere]">
                  {c.source} · {c.path === '' ? t('ui.map.root') : <Path text={c.path} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card
        title={t('ui.uil.components')}
        testId="ui-components"
        aside={
          <span className="text-[12px] text-muted" data-testid="ui-components-count">
            {t('ui.uil.componentsCount', { count: num(view.componentsTotal) })}
          </span>
        }
      >
        {view.components.length === 0 ? (
          <Empty testId="ui-components-empty">{t('ui.uil.noComponents')}</Empty>
        ) : (
          <>
            <ul className="grid gap-x-4 gap-y-0.5 text-[13px] md:grid-cols-2" data-testid="ui-components-list">
              {view.components.map((p) => (
                <li key={p} className="[overflow-wrap:anywhere]">
                  <ItemButton id={`file:${p}`} testId="ui-component" className="font-normal">
                    <Path text={p} />
                  </ItemButton>
                </li>
              ))}
            </ul>
            {more > 0 && (
              <p className="mt-1 text-[12px] text-muted" data-testid="ui-components-more">
                {t('ui.map.moreFiles', { count: num(more) })}
              </p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

type Suite = TestsLens['items'][number];

export function Tests({ view }: { view: TestsLens }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const name = useItemName();
  const suites: Column<Suite>[] = [
    {
      id: 'framework',
      label: t('ui.tests.framework'),
      sort: (s) => s.framework,
      cell: (s) => (
        <ItemButton id={s.id} testId="suite-name">
          {name(s.framework, 'test-suite')}
        </ItemButton>
      ),
    },
    {
      id: 'dir',
      label: t('ui.tests.dir'),
      sort: (s) => s.dir,
      testId: 'suite-dir',
      cell: (s) => (s.dir === '' ? t('ui.map.root') : <Path text={s.dir} />),
    },
    {
      id: 'files',
      label: t('ui.tests.files'),
      align: 'right',
      sort: (s) => s.files,
      testId: 'suite-files',
      cell: (s) => <span className="num">{num(s.files)}</span>,
    },
    {
      id: 'tests',
      label: t('ui.tests.tests'),
      align: 'right',
      sort: (s) => s.tests,
      testId: 'suite-tests',
      cell: (s) => <span className="num">{num(s.tests)}</span>,
    },
    {
      id: 'config',
      label: t('ui.tests.config'),
      expert: true,
      sort: (s) => s.config,
      cell: (s) => (s.config === undefined ? <span className="text-muted">—</span> : <Where path={s.config} />),
    },
    {
      id: 'coverage',
      label: t('ui.tests.coverage'),
      align: 'right',
      sort: (s) => s.coverage?.percent,
      testId: 'suite-coverage',
      cell: (s) =>
        s.coverage === undefined ? (
          <span className="text-muted">—</span>
        ) : (
          <span className="num">{t('ui.tests.percent', { percent: num(s.coverage.percent) })}</span>
        ),
    },
  ];
  const layers = LAYER_IDS.filter((id) => (view.tested[id] ?? 0) + (view.untested[id] ?? 0) > 0);
  const run = view.lastRun;
  return (
    <div className="flex flex-col gap-3" data-testid="lens-tests-view">
      <Card
        title={t('ui.tests.suites')}
        testId="tests-suites"
        aside={
          <span className="text-[12px] text-muted" data-testid="tests-count">
            {t('ui.tests.count', { count: num(view.items.length) })}
          </span>
        }
      >
        <LensTable
          rows={view.items}
          columns={suites}
          rowKey={(s) => s.id}
          rowItem={(s) => s.id}
          text={(s) => `${s.framework} ${s.dir} ${s.config ?? ''}`}
          caption={t('ui.tests.suites')}
          prefix="suite"
          empty={
            <LensEmpty notRead={view.notRead} prefix="suite">
              {t('ui.tests.none')}
            </LensEmpty>
          }
        />
        <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="suite" />
      </Card>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={t('ui.tests.lastRun')} testId="tests-last-run">
          {run ? (
            <p
              className={`flex flex-wrap items-center gap-x-2 ${run.ok ? 'text-good' : 'text-bad'}`}
              data-testid="tests-run"
            >
              <ToneIcon tone={run.ok ? 'good' : 'bad'} />
              <span className="font-medium" data-testid="tests-run-result">
                {t(run.ok ? 'ui.tests.passed' : 'ui.tests.failed')}
              </span>
              <span className="num text-ink">
                {[
                  run.passed === undefined ? undefined : t('ui.tests.passedCount', { count: num(run.passed) }),
                  run.failed === undefined ? undefined : t('ui.tests.failedCount', { count: num(run.failed) }),
                  run.total === undefined ? undefined : t('ui.tests.totalCount', { count: num(run.total) }),
                ]
                  .filter((x) => x !== undefined)
                  .join(' · ')}
              </span>
              <span className="text-[12px] text-muted">{stamp(run.at, lang)}</span>
            </p>
          ) : (
            <Empty testId="tests-no-run">{t('ui.tests.noRun')}</Empty>
          )}
        </Card>
        <Card title={t('ui.tests.byLayer')} testId="tests-by-layer">
          {layers.length === 0 ? (
            <Empty testId="tests-by-layer-empty">{t('ui.tests.none')}</Empty>
          ) : (
            <ul className="flex flex-col gap-0.5 text-[13px]">
              {layers.map((id) => (
                <li key={id} data-testid={`tests-layer-${id}`}>
                  <span className="font-medium">{t(`ui.layer.${id}`)}</span>{' '}
                  <span className="num text-muted">
                    {t('ui.tests.layerLine', {
                      tested: num(view.tested[id] ?? 0),
                      untested: num(view.untested[id] ?? 0),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card title={t('ui.tests.untestedEndpoints')} testId="tests-untested">
        {view.untestedEndpoints.length === 0 ? (
          <Empty testId="tests-all-tested">{t('ui.tests.allTested')}</Empty>
        ) : (
          <ul className="flex flex-col gap-0.5 text-[13px]" data-testid="tests-untested-list">
            {view.untestedEndpoints.map((e) => (
              <li key={e.id} className="[overflow-wrap:anywhere]">
                <ItemButton id={e.id} testId="tests-untested-endpoint">
                  {name(e.title, e.kind)}
                </ItemButton>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
