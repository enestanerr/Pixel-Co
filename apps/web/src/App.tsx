// The route switch (docs/17 §1): sign-in, first run, and the pages inside the frame. The token
// lives in this tab; without one the page says how to get one.
import { brand, type SessionSummary } from '@seyir/core';
import { useCallback, useEffect, useState } from 'react';
import { AlertBell } from './alerts.tsx';
import { onSignedOut, readToken } from './api.ts';
import { useLiveStream } from './live.ts';
import { ConnectionPage } from './pages/connection.tsx';
import { FirstRunPage } from './pages/first.tsx';
import { HealthPage } from './pages/health.tsx';
import { HistoryPage } from './pages/history.tsx';
import { MapPage } from './pages/map.tsx';
import { PreviewPage } from './pages/preview.tsx';
import { ProjectsPage } from './pages/projects.tsx';
import { NoToken, SignIn } from './pages/signin.tsx';
import { WorkshopPage } from './pages/workshop.tsx';
import { useRoute } from './router.ts';
import { Shell } from './shell.tsx';
import { useUi } from './store.ts';

export function App() {
  const route = useRoute();
  const lang = useUi((s) => s.lang);
  const theme = useUi((s) => s.theme);
  const [signedIn, setSignedIn] = useState(() => readToken() !== undefined);
  // The sign-in code is held here, not read from the address: the sign-in page removes it from
  // the address at once, and the page must stay until the code is traded.
  const linkCode = route.page === 'auth' ? route.code : undefined;
  const [code, setCode] = useState(linkCode);
  const [session, setSession] = useState<SessionSummary | undefined>();
  const signIn = useCallback(() => {
    setSignedIn(true);
    setCode(undefined);
  }, []);

  useEffect(() => {
    if (linkCode !== undefined) setCode(linkCode);
  }, [linkCode]);
  useEffect(() => onSignedOut(() => setSignedIn(false)), []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = brand.name;
  }, [lang]);
  // A chosen theme overrides the system's; none chosen, the style sheet follows the system.
  useEffect(() => {
    const root = document.documentElement;
    if (theme) root.dataset.theme = theme;
    else delete root.dataset.theme;
  }, [theme]);
  useLiveStream(signedIn && code === undefined);

  if (code !== undefined) return <SignIn code={code} onDone={signIn} />;
  if (route.page === 'auth') return null;
  if (!signedIn) return <NoToken />;
  if (route.page === 'first') return <FirstRunPage />;

  const projectId = 'projectId' in route ? route.projectId : undefined;
  return (
    <Shell
      route={route}
      session={route.page === 'workshop' ? session : undefined}
      alerts={<AlertBell projectId={projectId} />}
    >
      {route.page === 'projects' && <ProjectsPage />}
      {route.page === 'workshop' && (
        <WorkshopPage projectId={route.projectId} sessionId={route.sessionId} onSession={setSession} />
      )}
      {route.page === 'map' && <MapPage route={route} />}
      {route.page === 'health' && <HealthPage route={route} />}
      {route.page === 'preview' && <PreviewPage projectId={route.projectId} />}
      {route.page === 'history' && <HistoryPage projectId={route.projectId} sessionId={route.sessionId} />}
      {route.page === 'connection' && <ConnectionPage projectId={route.projectId} />}
    </Shell>
  );
}
