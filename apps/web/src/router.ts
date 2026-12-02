// Addresses are kept in the hash and stay valid (docs/17 §1): `#/p/<project>/atolye?oturum=<id>`,
// `#/p/<project>/harita?mercek=<lens>&oge=<item>`. The map also keeps what docs/17 §8 puts in the
// address bar: "ajanı izle" (`izle=1`), "bu oturumun izi" (`iz=1`), each lens table's filter
// (`suz-<table>`) and sort (`sira-<table>=<column>`, `-<column>` for the reverse), and the finding
// shown over it (`bulgu=<id>`) and the layer box open on it (`katman=<layer>`, from the workshop's building). The health page keeps its tab (`#/p/<project>/saglik?sekme=kapanan`).
// Parsing never throws; a value it does not know is left out, and an address it does not know shows
// the projects.
import { LAYER_IDS, type LayerId, LENS_IDS, type LensId, withoutControls } from '@seyir/core';
import { useSyncExternalStore } from 'react';

/** The lens tables whose filter and sort the address keeps, by the prefix of their test ids. */
export const TABLE_IDS = ['lib', 'env', 'api', 'data', 'model', 'prompt', 'page', 'suite'] as const;
export type TableId = (typeof TABLE_IDS)[number];

/** A lens table's filter text and sort, as the address keeps them. */
export interface TableView {
  q?: string | undefined;
  sort?: { column: string; dir: 'asc' | 'desc' } | undefined;
}

export interface MapRoute {
  page: 'map';
  projectId: string;
  lens?: LensId | undefined;
  item?: string | undefined;
  /** "Ajanı izle" is on. */
  follow?: true | undefined;
  /** "Bu oturumun izi" is open. */
  trail?: true | undefined;
  tables?: Partial<Record<TableId, TableView>> | undefined;
  /** The finding shown over the map (a risk mark or a finding's name was clicked). */
  finding?: string | undefined;
  /** The layer box open on arrival (a floor of the workshop's building was clicked). */
  layer?: LayerId | undefined;
}

/** The health page's tabs: open gaps, closed ones, and the ones the person closed (docs/17 §4). */
export const HEALTH_TABS = ['open', 'resolved', 'dismissed'] as const;
export type HealthTab = (typeof HEALTH_TABS)[number];
const TAB_WORDS: Readonly<Record<Exclude<HealthTab, 'open'>, string>> = {
  resolved: 'kapanan',
  dismissed: 'kapatilan',
};

export interface HealthRoute {
  page: 'health';
  projectId: string;
  /** The open gaps when absent. */
  tab?: Exclude<HealthTab, 'open'> | undefined;
}

export type Route =
  | { page: 'projects' }
  | { page: 'auth'; code: string }
  | { page: 'first' }
  | { page: 'workshop'; projectId: string; sessionId?: string }
  | { page: 'history'; projectId: string; sessionId?: string }
  | MapRoute
  | HealthRoute
  | { page: 'preview'; projectId: string }
  | { page: 'connection'; projectId?: string };

const SECTIONS = {
  atolye: 'workshop',
  harita: 'map',
  saglik: 'health',
  onizleme: 'preview',
  gecmis: 'history',
  baglanti: 'connection',
} as const;
type Section = keyof typeof SECTIONS;
const isSection = (s: string): s is Section => Object.hasOwn(SECTIONS, s);
const isLens = (s: string): s is LensId => (LENS_IDS as readonly string[]).includes(s);
const isLayer = (s: string): s is LayerId => (LAYER_IDS as readonly string[]).includes(s);
/** The lens a map address shows when it names none. */
const DEFAULT_LENS: LensId = 'architecture';
/** The longest item id an address keeps. */
const ITEM_MAX = 2048;
/** The longest filter an address keeps: as long as the filter box takes. */
export const FILTER_MAX = 200;
/** A column id, `-` first for the reverse order. Anchored and bounded: a long value fails at once. */
const SORT = /^-?[a-z]{1,32}$/;
/**
 * A finding id as the engine writes one (`G-04:<16 hex digits>`, `KR-T3:project`); anything else is
 * left out. Anchored and bounded like the sort.
 */
const FINDING_ID = /^(?:G-\d{2}|KR-[A-Z]\d):[A-Za-z0-9._-]{1,120}$/;

const decode = (s: string): string | undefined => {
  try {
    const v = decodeURIComponent(s);
    return v === '' ? undefined : v;
  } catch {
    return undefined;
  }
};

/** Each table's filter and sort; a sort that is not a column id is left out. */
function parseTables(query: URLSearchParams): MapRoute['tables'] {
  const tables: Partial<Record<TableId, TableView>> = {};
  let any = false;
  for (const id of TABLE_IDS) {
    const q = withoutControls((query.get(`suz-${id}`) ?? '').slice(0, FILTER_MAX));
    const sort = query.get(`sira-${id}`) ?? '';
    const view: TableView = {};
    if (q !== '') view.q = q;
    if (SORT.test(sort)) {
      view.sort = sort.startsWith('-') ? { column: sort.slice(1), dir: 'desc' } : { column: sort, dir: 'asc' };
    }
    if (view.q !== undefined || view.sort !== undefined) {
      tables[id] = view;
      any = true;
    }
  }
  return any ? tables : undefined;
}

function parseMap(projectId: string, query: URLSearchParams): MapRoute {
  const lens = query.get('mercek') ?? '';
  // The selected item (docs/17 §3); an id is never longer than a path the routes take.
  const item = (query.get('oge') ?? '').slice(0, ITEM_MAX);
  const finding = query.get('bulgu') ?? '';
  const layer = query.get('katman') ?? '';
  const tables = parseTables(query);
  return {
    page: 'map',
    projectId,
    ...(isLens(lens) && lens !== DEFAULT_LENS ? { lens } : {}),
    ...(item === '' ? {} : { item }),
    ...(query.get('izle') === '1' ? { follow: true } : {}),
    ...(query.get('iz') === '1' ? { trail: true } : {}),
    ...(tables ? { tables } : {}),
    ...(FINDING_ID.test(finding) ? { finding } : {}),
    ...(isLayer(layer) ? { layer } : {}),
  };
}

function parseHealth(projectId: string, query: URLSearchParams): HealthRoute {
  const word = query.get('sekme') ?? '';
  const tab = (Object.keys(TAB_WORDS) as Array<keyof typeof TAB_WORDS>).find((k) => TAB_WORDS[k] === word);
  return tab ? { page: 'health', projectId, tab } : { page: 'health', projectId };
}

export function parseRoute(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const q = raw.indexOf('?');
  const pathPart = q < 0 ? raw : raw.slice(0, q);
  const query = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1));
  const parts = pathPart.split('/').filter((p) => p !== '');
  if (parts[0] === 'auth') {
    const code = query.get('t');
    return code ? { page: 'auth', code } : { page: 'projects' };
  }
  if (parts[0] === 'ilk' && parts.length === 1) return { page: 'first' };
  if (parts[0] === 'baglanti' && parts.length === 1) return { page: 'connection' };
  if (parts[0] === 'p' && parts.length === 3) {
    const projectId = decode(parts[1] ?? '');
    const section = parts[2] ?? '';
    if (projectId && isSection(section)) {
      const page = SECTIONS[section];
      if (page === 'connection' || page === 'preview') return { page, projectId };
      if (page === 'map') return parseMap(projectId, query);
      if (page === 'health') return parseHealth(projectId, query);
      const sessionId = query.get('oturum') ?? undefined;
      return sessionId ? { page, projectId, sessionId } : { page, projectId };
    }
  }
  return { page: 'projects' };
}

function mapHref(route: MapRoute): string {
  const base = `#/p/${encodeURIComponent(route.projectId)}/harita`;
  const query = new URLSearchParams();
  if (route.lens && route.lens !== DEFAULT_LENS) query.set('mercek', route.lens);
  if (route.item) query.set('oge', route.item);
  if (route.follow) query.set('izle', '1');
  if (route.trail) query.set('iz', '1');
  for (const id of TABLE_IDS) {
    const view = route.tables?.[id];
    if (view?.q) query.set(`suz-${id}`, view.q.slice(0, FILTER_MAX));
    if (view?.sort && SORT.test(view.sort.column)) {
      query.set(`sira-${id}`, `${view.sort.dir === 'desc' ? '-' : ''}${view.sort.column}`);
    }
  }
  if (route.finding && FINDING_ID.test(route.finding)) query.set('bulgu', route.finding);
  if (route.layer && isLayer(route.layer)) query.set('katman', route.layer);
  return query.size > 0 ? `${base}?${query}` : base;
}

export function href(route: Route): string {
  switch (route.page) {
    case 'projects':
      return '#/';
    case 'auth':
      return `#/auth?t=${encodeURIComponent(route.code)}`;
    case 'first':
      return '#/ilk';
    case 'connection':
      return route.projectId ? `#/p/${encodeURIComponent(route.projectId)}/baglanti` : '#/baglanti';
    case 'map':
      return mapHref(route);
    case 'health': {
      const base = `#/p/${encodeURIComponent(route.projectId)}/saglik`;
      return route.tab ? `${base}?sekme=${TAB_WORDS[route.tab]}` : base;
    }
    case 'preview':
      return `#/p/${encodeURIComponent(route.projectId)}/onizleme`;
    case 'workshop':
    case 'history': {
      const section = route.page === 'workshop' ? 'atolye' : 'gecmis';
      const base = `#/p/${encodeURIComponent(route.projectId)}/${section}`;
      return route.sessionId ? `${base}?oturum=${encodeURIComponent(route.sessionId)}` : base;
    }
  }
}

export function navigate(route: Route, replace = false): void {
  const target = href(route);
  if (replace) history.replaceState(null, '', target);
  else history.pushState(null, '', target);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/**
 * Changes the map's address in place, without a new history entry: each call starts from the
 * address as it is now, so two changes in a row (stop following, then select) both stay.
 */
export function updateMap(change: (route: MapRoute) => MapRoute): void {
  const route = parseRoute(location.hash);
  if (route.page !== 'map') return;
  const next = change(route);
  if (href(next) !== href(route)) navigate(next, true);
}

/** The map route with one table's view changed; an emptied view leaves the address. */
export function withTable(route: MapRoute, id: TableId, change: (view: TableView) => TableView): MapRoute {
  const view = change(route.tables?.[id] ?? {});
  const tables = { ...route.tables };
  if (view.q || view.sort) tables[id] = view;
  else delete tables[id];
  return { ...route, tables: Object.keys(tables).length > 0 ? tables : undefined };
}

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  window.addEventListener('popstate', notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    window.removeEventListener('popstate', notify);
  };
};

/** The current route; re-renders on every address change. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRoute(hash);
}
