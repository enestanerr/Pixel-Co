// The preview bench's readings and writes (docs/18 §6, decision 0030 item 17). The engine finds,
// starts, checks and shoots; this page asks, shows and sends what the person chose. The status is
// read every PREVIEW_HEALTH_MS (more often while a server starts), the timeline while a shot is on
// its way. Screenshots come as blobs over the token header, never with the token in an address.
import {
  Checkpoint,
  CheckpointDetail,
  CheckpointDiff,
  CheckpointFileDiff,
  CheckpointShots,
  Journey,
  type Lang,
  NodeDetail,
  PREVIEW_HEALTH_MS,
  type PreviewStartBody,
  PreviewStatus,
  Timeline,
  type TryRequest,
  TryResponse,
} from '@seyir/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { request, requestBlob } from '../api.ts';
import { queryClient } from '../data.ts';
import { useUi } from '../store.ts';
import type { JourneyItem } from './journey-model.ts';

const enc = encodeURIComponent;
const base = (projectId: string) => `/api/v1/projects/${enc(projectId)}`;

export const previewKeys = {
  status: (projectId: string, lang: Lang) => ['preview', projectId, lang] as const,
  timeline: (projectId: string, lang: Lang) => ['timeline', projectId, lang] as const,
  shots: (projectId: string, cid: string, lang: Lang) => ['shots', projectId, cid, lang] as const,
  shot: (projectId: string, cid: string, name: string) => ['shot', projectId, cid, name] as const,
  detail: (projectId: string, cid: string) => ['checkpoint', projectId, cid] as const,
  diff: (projectId: string, from: string, to: string, lang: Lang) => ['cpdiff', projectId, from, to, lang] as const,
  file: (projectId: string, from: string, to: string, path: string) => ['cpfile', projectId, from, to, path] as const,
};

/** While a server starts the status is read every second, so "running" shows as soon as it is. */
export const STARTING_POLL_MS = 1000;
/** While a checkpoint's screenshots are on their way the timeline is read this often. */
export const SHOTS_POLL_MS = 2000;

export function usePreview(projectId: string) {
  const lang = useUi((s) => s.lang);
  return useQuery({
    queryKey: previewKeys.status(projectId, lang),
    queryFn: () => request(`${base(projectId)}/preview`, PreviewStatus, { query: { lang } }),
    refetchInterval: (q) => (q.state.data?.server.state === 'starting' ? STARTING_POLL_MS : PREVIEW_HEALTH_MS),
    staleTime: 0,
    retry: false,
  });
}

function putStatus(status: PreviewStatus, lang: Lang): PreviewStatus {
  queryClient.setQueryData(previewKeys.status(status.projectId, lang), status);
  return status;
}

/** Reads the status again now: a fresh one-time code, after a refusal. */
export const readPreview = (projectId: string, lang: Lang) =>
  queryClient.fetchQuery({
    queryKey: previewKeys.status(projectId, lang),
    queryFn: () => request(`${base(projectId)}/preview`, PreviewStatus, { query: { lang } }),
    staleTime: 0,
  });

/** Runs a candidate or joins a port, with the code `GET …/preview` gave; the answer is the new status. */
export async function startPreview(projectId: string, body: PreviewStartBody, lang: Lang): Promise<PreviewStatus> {
  const status = await request(`${base(projectId)}/preview/start`, PreviewStatus, {
    method: 'POST',
    body,
    query: { lang },
  });
  return putStatus(status, lang);
}

/** Stops a server the engine started; for any other, only leaves it. */
export async function stopPreview(projectId: string, lang: Lang): Promise<PreviewStatus> {
  const status = await request(`${base(projectId)}/preview/stop`, PreviewStatus, {
    method: 'POST',
    body: {},
    query: { lang },
  });
  return putStatus(status, lang);
}

/** The pages to shoot besides the root. */
export async function savePages(projectId: string, paths: string[], lang: Lang): Promise<PreviewStatus> {
  const status = await request(`${base(projectId)}/preview/pages`, PreviewStatus, {
    method: 'PUT',
    body: { paths },
    query: { lang },
  });
  return putStatus(status, lang);
}

/** The try-out: the engine sends it to the running server on 127.0.0.1 and nowhere else. */
export const sendTry = (projectId: string, body: TryRequest, lang: Lang) =>
  request(`${base(projectId)}/preview/request`, TryResponse, { method: 'POST', body, query: { lang } });

/** The person's checkpoint (A10.4); its screenshots follow in the background. */
export async function takeCheckpoint(projectId: string, label: string | undefined, lang: Lang): Promise<Checkpoint> {
  const cp = await request(`${base(projectId)}/checkpoints`, Checkpoint, {
    method: 'POST',
    body: label ? { label } : {},
    query: { lang },
  });
  await queryClient.invalidateQueries({ queryKey: ['timeline', projectId] });
  return cp;
}

export function useTimeline(projectId: string) {
  const lang = useUi((s) => s.lang);
  return useQuery({
    queryKey: previewKeys.timeline(projectId, lang),
    queryFn: () => request(`${base(projectId)}/preview/timeline`, Timeline, { query: { lang } }),
    refetchInterval: (q) =>
      q.state.data?.items.some((i) => i.shots === 'pending') ? SHOTS_POLL_MS : PREVIEW_HEALTH_MS,
    retry: false,
  });
}

/** A checkpoint's screenshots and, when there are none, why. A finished list does not change. */
export function useShots(projectId: string, cid: string | undefined, pending = false) {
  const lang = useUi((s) => s.lang);
  return useQuery({
    queryKey: previewKeys.shots(projectId, cid ?? '', lang),
    queryFn: () =>
      request(`${base(projectId)}/checkpoints/${enc(cid ?? '')}/shots`, CheckpointShots, { query: { lang } }),
    enabled: cid !== undefined,
    refetchInterval: (q) => (pending || q.state.data?.state === 'pending' ? SHOTS_POLL_MS : false),
    staleTime: pending ? 0 : Number.POSITIVE_INFINITY,
    retry: false,
  });
}

/** One screenshot as a PNG blob; a shot never changes once taken. */
export const useShotBlob = (projectId: string, cid: string | undefined, name: string | undefined) =>
  useQuery({
    queryKey: previewKeys.shot(projectId, cid ?? '', name ?? ''),
    queryFn: () =>
      requestBlob(`${base(projectId)}/checkpoints/${enc(cid ?? '')}/shots/${enc(name ?? '')}`, 'image/png'),
    enabled: cid !== undefined && name !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

/** How many times a checkpoint is read again while its git reference is on its way (2 s apart). */
const GIT_POLLS_MAX = 60;

/**
 * What a checkpoint holds besides its screenshots (A11.4): the git reference, the scores, the map and
 * the usage of that moment. The git reference follows in the background, so a checkpoint without it
 * that still lists it as missing is read again until it comes; after that it does not change.
 */
export const useCheckpointDetail = (projectId: string, cid: string | undefined) =>
  useQuery({
    queryKey: previewKeys.detail(projectId, cid ?? ''),
    queryFn: () => request(`${base(projectId)}/checkpoints/${enc(cid ?? '')}`, CheckpointDetail),
    enabled: cid !== undefined,
    refetchInterval: (q) =>
      gitPending(q.state.data) && q.state.dataUpdateCount < GIT_POLLS_MAX ? SHOTS_POLL_MS : false,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

/** A checkpoint read whose git reference has not come yet: it lacks the part and still names it missing. */
export const gitPending = (d: CheckpointDetail | undefined): boolean =>
  d !== undefined && d.git === undefined && d.missing.includes('git');

/**
 * Whether a checkpoint is no longer waited for: read with its git reference or without hope of one,
 * read as many times as it is polled, or not readable at all.
 */
export function useCheckpointSettled(projectId: string, cid: string): boolean {
  const q = useCheckpointDetail(projectId, cid);
  if (q.isError) return true;
  if (q.data === undefined) return false;
  const reads = queryClient.getQueryState(previewKeys.detail(projectId, cid))?.dataUpdateCount ?? 0;
  return !gitPending(q.data) || reads >= GIT_POLLS_MAX;
}

/**
 * The files that differ between two checkpoints, and the ready request to go back to the older one.
 * Asked only once both points are `ready` (their git references came or will not): an answer given
 * before would say there is nothing to compare and, kept, would go on saying it.
 */
export function useCheckpointDiff(projectId: string, from: string | undefined, to: string | undefined, ready = true) {
  const lang = useUi((s) => s.lang);
  return useQuery({
    queryKey: previewKeys.diff(projectId, from ?? '', to ?? '', lang),
    queryFn: () =>
      request(`${base(projectId)}/checkpoints/${enc(from ?? '')}/diff/${enc(to ?? '')}`, CheckpointDiff, {
        query: { lang },
      }),
    enabled: ready && from !== undefined && to !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

/** One file between two checkpoints, line by line (the A6 shape). */
export const useCheckpointFileDiff = (projectId: string, from: string, to: string, path: string | undefined) =>
  useQuery({
    queryKey: previewKeys.file(projectId, from, to, path ?? ''),
    queryFn: () =>
      request(`${base(projectId)}/checkpoints/${enc(from)}/diff/${enc(to)}`, CheckpointFileDiff, {
        query: { path },
      }),
    enabled: path !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

/** The layer the map puts an item in, for the reload rule; a gone item has none. */
export async function layerOf(projectId: string, id: string): Promise<string | undefined> {
  const detail = await queryClient.fetchQuery({
    queryKey: ['node', projectId, id],
    queryFn: () => request(`${base(projectId)}/map/nodes/${enc(id)}`, NodeDetail),
    staleTime: 0,
    retry: false,
  });
  return detail.node.layer;
}

/** The journey is read this often: a new frame comes at most once a minute (decision 0045). */
export const JOURNEY_POLL_MS = 15_000;

/** The app's frames and the project's screenshots, each oldest first. */
export const useJourney = (projectId: string) =>
  useQuery({
    queryKey: ['journey', projectId] as const,
    queryFn: () => request(`${base(projectId)}/journey`, Journey),
    refetchInterval: JOURNEY_POLL_MS,
    retry: false,
  });

const IMAGE_TYPE = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const;

const journeyImageKey = (projectId: string, item: JourneyItem | undefined) =>
  ['journey-image', projectId, item?.key ?? ''] as const;

/** A frame or a screenshot as a blob of the type the engine must send. */
function journeyImage(projectId: string, item: JourneyItem): Promise<Blob> {
  return item.kind === 'frame'
    ? requestBlob(`${base(projectId)}/journey/frames/${enc(item.id)}`, IMAGE_TYPE.png)
    : requestBlob(`${base(projectId)}/journey/shot`, IMAGE_TYPE[item.type], { path: item.path });
}

/**
 * One image of the journey. A frame never changes; a screenshot's key carries its time and size, so
 * one the tests wrote again is read again. With keep the image shown stays until the next has come.
 */
export const useJourneyImage = (projectId: string, item: JourneyItem | undefined, keep = false) =>
  useQuery({
    queryKey: journeyImageKey(projectId, item),
    queryFn: () => (item ? journeyImage(projectId, item) : Promise.reject(new Error('no item'))),
    enabled: item !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    ...(keep ? { placeholderData: keepPreviousData } : {}),
  });

/** Reads an image ahead, so a time-lapse does not wait on it. */
export const prefetchJourneyImage = (projectId: string, item: JourneyItem) =>
  queryClient.prefetchQuery({
    queryKey: journeyImageKey(projectId, item),
    queryFn: () => journeyImage(projectId, item),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
