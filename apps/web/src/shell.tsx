// The frame around every page (decisions 0038 and 0043, docs/17 §1): one bar across the top with the
// logo, the pages with their pixel signs (the current one underlined in ink), and on the right the
// project picker, the connection, mode, language, theme and the alert bell. On a wide window the
// page fills the rest and scrolls inside itself; narrower, the bar wraps and the page scrolls whole.
import { formatDuration, type MessageKey, type SessionSummary } from '@seyir/core';
import { type ReactNode, useEffect, useState } from 'react';
import { useProjects } from './data.ts';
import { useT } from './i18n.ts';
import { type IconName, PixelIcon } from './pixel-icons.tsx';
import { href, navigate, type Route } from './router.ts';
import { Logo } from './signs.tsx';
import { type Theme, useUi } from './store.ts';
import { Segmented, ToneIcon } from './ui.tsx';

const CHANNELS = ['hook', 'otel', 'statusline', 'mod', 'mcp'] as const;

/** Ticks every second while mounted, for "2 min ago" and running durations. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const DARK = '(prefers-color-scheme: dark)';

/** The system's theme, followed while the person has not chosen one. */
function useSystemTheme(): Theme {
  const [dark, setDark] = useState(() => window.matchMedia?.(DARK).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(DARK);
    if (!query) return;
    const change = () => setDark(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return dark ? 'dark' : 'light';
}

function StreamState({ session }: { session: SessionSummary | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const stream = useUi((s) => s.stream);
  const freshAt = useUi((s) => s.freshAt);
  const now = useNow();
  const look = 'flex max-w-[22rem] items-start gap-1.5 text-[12px] leading-4';
  if (stream === 'lost') {
    const age = freshAt === undefined ? '—' : formatDuration(Math.max(0, now - freshAt), lang);
    return (
      <span className={`${look} text-wait`} role="status" data-testid="stream-lost">
        <ToneIcon tone="wait" className="mt-px" />
        {t('ui.stream.lost', { age })}
      </span>
    );
  }
  if (stream === 'connecting') {
    return (
      <span className={`${look} text-muted`} role="status" data-testid="stream-connecting">
        <ToneIcon tone="info" className="mt-px" />
        {t('ui.stream.connecting')}
      </span>
    );
  }
  const on = session ? CHANNELS.filter((c) => session.connection[c]) : [];
  // The page is in touch with the engine, but nothing reports this session as it happens
  // (an imported log, or a session that ran before the connection).
  if (session && on.length === 0) {
    return (
      <span className={`${look} text-muted`} role="status" data-testid="stream-off">
        <ToneIcon tone="info" className="mt-px" />
        {t('ui.stream.off')}
      </span>
    );
  }
  // In the bar the word alone; which channels report is said on hover and to screen readers.
  const channels =
    on.length > 0 ? t('ui.stream.channels', { channels: on.map((c) => t(`ui.channel.${c}`)).join(' · ') }) : undefined;
  return (
    <span className={`${look} text-good`} role="status" title={channels} data-testid="stream-live">
      <ToneIcon tone="good" className="mt-px" />
      <span className="text-ink" aria-hidden={channels ? true : undefined}>
        {t('ui.stream.live')}
      </span>
      {channels && <span className="sr-only">{channels}</span>}
    </span>
  );
}

type PageName = 'workshop' | 'map' | 'health' | 'preview' | 'history' | 'connection';

/** A project's pages, in the rail's order, with their catalogue name and sign. */
const PAGES: ReadonlyArray<readonly [PageName, MessageKey, IconName]> = [
  ['workshop', 'ui.nav.workshop', 'workshop'],
  ['map', 'ui.nav.map', 'map'],
  ['health', 'ui.nav.health', 'health'],
  ['preview', 'ui.preview.nav', 'preview'],
  ['history', 'ui.nav.history', 'history'],
  ['connection', 'ui.nav.connection', 'connection'],
];

function NavItem({
  to,
  current,
  icon,
  label,
  testId,
}: {
  to: string;
  current: boolean;
  icon: IconName;
  label: string;
  testId: string;
}) {
  return (
    <a href={to} aria-current={current ? 'page' : undefined} className="nav-item" title={label} data-testid={testId}>
      <PixelIcon name={icon} className="nav-icon" />
      {/* Where the bar is short of room it shows the signs alone; the name stays for screen readers. */}
      <span className="nav-label">{label}</span>
    </a>
  );
}

/** The bar at the top of a page: its name in the building's face, and the project it belongs to. */
export function PageBar({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <div className="page-bar" data-testid={testId}>
      {children}
    </div>
  );
}

const TITLE: Record<Exclude<Route['page'], 'auth' | 'first'>, MessageKey> = {
  projects: 'ui.nav.projects',
  workshop: 'ui.nav.workshop',
  map: 'ui.nav.map',
  health: 'ui.nav.health',
  preview: 'ui.preview.nav',
  history: 'ui.nav.history',
  connection: 'ui.nav.connection',
};

export function Shell({
  route,
  session,
  alerts,
  children,
}: {
  route: Route;
  session?: SessionSummary | undefined;
  alerts: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const { lang, voice, theme, setLang, setVoice, setTheme } = useUi();
  const system = useSystemTheme();
  const projects = useProjects();
  const projectId = 'projectId' in route ? route.projectId : undefined;
  const project = projectId ? projects.data?.items.find((p) => p.id === projectId) : undefined;
  // The workshop draws its own top bar (what the agent is doing now) and fills the window itself.
  const own = route.page === 'workshop';
  const title = route.page === 'auth' || route.page === 'first' ? undefined : TITLE[route.page];

  return (
    <div className="app-shell">
      <header className="topbar">
        <a href="#/" className="top-brand" data-testid="nav-home">
          <Logo />
        </a>
        <nav aria-label={t('ui.top.pages')} className="top-nav">
          <NavItem
            to="#/"
            current={route.page === 'projects'}
            icon="projects"
            label={t('ui.nav.projects')}
            testId="nav-projects"
          />
          {projectId &&
            PAGES.map(([page, key, icon]) => (
              <NavItem
                key={page}
                to={href({ page, projectId })}
                current={route.page === page}
                icon={icon}
                label={t(key)}
                testId={`nav-${page}`}
              />
            ))}
        </nav>
        <div className="top-tools">
          <label className="flex min-w-0 items-center">
            <span className="sr-only">{t('ui.top.project')}</span>
            <select
              className="picker"
              value={projectId ?? ''}
              onChange={(e) =>
                navigate(e.target.value === '' ? { page: 'projects' } : { page: 'workshop', projectId: e.target.value })
              }
              data-testid="project-picker"
            >
              <option value="">{t('ui.top.allProjects')}</option>
              {(projects.data?.items ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <StreamState session={session} />
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label={t('ui.top.mode')}
              value={voice}
              onChange={setVoice}
              options={[
                { value: 'simple', label: t('common.voice.simple') },
                { value: 'expert', label: t('common.voice.expert') },
              ]}
              testId="voice"
            />
            <Segmented
              label={t('ui.top.lang')}
              value={lang}
              onChange={setLang}
              options={[
                { value: 'tr', label: 'TR' },
                { value: 'en', label: 'EN' },
              ]}
              testId="lang"
            />
            <Segmented
              label={t('ui.top.theme')}
              value={theme ?? system}
              onChange={setTheme}
              options={[
                { value: 'light', label: t('ui.theme.light') },
                { value: 'dark', label: t('ui.theme.dark') },
              ]}
              testId="theme"
            />
            {alerts}
          </div>
        </div>
      </header>
      <main className="app-main">
        {own ? (
          children
        ) : (
          <>
            {title && (
              <PageBar testId="page-bar">
                <h1 className="page-title">{t(title)}</h1>
                {project && <span className="min-w-0 truncate text-muted">{project.name}</span>}
              </PageBar>
            )}
            <div className="page-scroll">
              <div className="mx-auto w-full max-w-[1680px] px-4 py-4">{children}</div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
