// Interface state (docs/17 §8): language, voice, the feed filter, the stream's health and how
// alerts may notify. Language, voice and the notification choices outlive the page, in
// localStorage; nothing here comes from the engine.
import { type AlertLevel, isLang, type Lang, langFromLocale, type Voice } from '@seyir/core';
import { create } from 'zustand';

export type StreamStatus = 'connecting' | 'live' | 'lost';
export type FeedFilter = 'all' | 'changes' | 'errors';
/** The workshop's side column shows one of these under the guide (decision 0037). */
export type WorkshopTab = 'feed' | 'progress' | 'fuel';
/** The page's colours (decision 0043); none chosen follows the system's. */
export type Theme = 'light' | 'dark';
export type NotifyPrefs = Readonly<Record<AlertLevel, boolean>>;
/** Hours with no notification and no sound (docs/09 §8); "HH:MM" in the person's own time. */
export interface QuietHours {
  readonly on: boolean;
  readonly from: string;
  readonly to: string;
}

interface UiState {
  lang: Lang;
  voice: Voice;
  /** Chosen by the person; undefined follows the system. */
  theme: Theme | undefined;
  feedFilter: FeedFilter;
  workshopTab: WorkshopTab;
  eventsOpen: boolean;
  stream: StreamStatus;
  /** When the last stream message or successful read arrived. */
  freshAt: number | undefined;
  /** Alert levels that may raise an operating system notification (docs/09 §8). */
  notify: NotifyPrefs;
  /** Alert levels whose notification plays a sound. */
  sound: NotifyPrefs;
  quiet: QuietHours;
  /** The preview reloads its frame when an interface file changes and the app did not (docs/14 §3). */
  previewReload: boolean;
  setLang(lang: Lang): void;
  setVoice(voice: Voice): void;
  setTheme(theme: Theme): void;
  setFeedFilter(filter: FeedFilter): void;
  setWorkshopTab(tab: WorkshopTab): void;
  setEventsOpen(open: boolean): void;
  setStream(status: StreamStatus): void;
  touch(at: number): void;
  setNotify(level: AlertLevel, on: boolean): void;
  setSound(level: AlertLevel, on: boolean): void;
  /** A time that is not "HH:MM" (a cleared field) keeps the one before. */
  setQuiet(change: Partial<QuietHours>): void;
  setPreviewReload(on: boolean): void;
}

const read = (key: string): string | undefined => {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
};
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage off: the choice lasts for this page.
  }
};

const storedLang = read('lang');
const storedVoice = read('voice');
const storedTheme = read('theme');
const DEFAULT_NOTIFY: NotifyPrefs = { urgent: true, attention: true, info: false };
// A level that notifies plays a sound unless the person turns it off; information is quiet.
const DEFAULT_SOUND: NotifyPrefs = { urgent: true, attention: true, info: false };
const DEFAULT_QUIET: QuietHours = { on: false, from: '22:00', to: '08:00' };
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const isClock = (v: unknown): v is string => typeof v === 'string' && CLOCK.test(v);

function storedObject(key: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(read(key) ?? 'null');
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function storedLevels(key: string, fallback: NotifyPrefs): NotifyPrefs {
  const v = storedObject(key);
  const pick = (level: AlertLevel): boolean => {
    const x = v?.[level];
    return typeof x === 'boolean' ? x : fallback[level];
  };
  return { urgent: pick('urgent'), attention: pick('attention'), info: pick('info') };
}

function storedQuiet(): QuietHours {
  const v = storedObject('quiet');
  const from = v?.from;
  const to = v?.to;
  return {
    on: v?.on === true,
    from: isClock(from) ? from : DEFAULT_QUIET.from,
    to: isClock(to) ? to : DEFAULT_QUIET.to,
  };
}

const minuteOfDay = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** Whether a moment falls in the quiet hours; they may run past midnight, and equal ends make none. */
export function isQuiet(quiet: QuietHours, at: Date): boolean {
  if (!quiet.on) return false;
  const from = minuteOfDay(quiet.from);
  const to = minuteOfDay(quiet.to);
  const m = at.getHours() * 60 + at.getMinutes();
  if (from < to) return m >= from && m < to;
  if (from > to) return m >= from || m < to;
  return false;
}

export const useUi = create<UiState>((set) => ({
  lang: isLang(storedLang) ? storedLang : langFromLocale(navigator.language),
  voice: storedVoice === 'expert' ? 'expert' : 'simple',
  theme: storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : undefined,
  feedFilter: 'all',
  workshopTab: 'feed',
  eventsOpen: false,
  stream: 'connecting',
  freshAt: undefined,
  notify: storedLevels('notify', DEFAULT_NOTIFY),
  sound: storedLevels('sound', DEFAULT_SOUND),
  quiet: storedQuiet(),
  previewReload: read('previewReload') !== 'off',
  setLang: (lang) => {
    write('lang', lang);
    set({ lang });
  },
  setVoice: (voice) => {
    write('voice', voice);
    set({ voice });
  },
  setTheme: (theme) => {
    write('theme', theme);
    set({ theme });
  },
  setFeedFilter: (feedFilter) => set({ feedFilter }),
  setWorkshopTab: (workshopTab) => set({ workshopTab }),
  setEventsOpen: (eventsOpen) => set({ eventsOpen }),
  setStream: (stream) => set({ stream }),
  touch: (freshAt) => set({ freshAt }),
  setNotify: (level, on) =>
    set((s) => {
      const notify = { ...s.notify, [level]: on };
      write('notify', JSON.stringify(notify));
      return { notify };
    }),
  setSound: (level, on) =>
    set((s) => {
      const sound = { ...s.sound, [level]: on };
      write('sound', JSON.stringify(sound));
      return { sound };
    }),
  setQuiet: (change) =>
    set((s) => {
      const quiet: QuietHours = {
        on: change.on ?? s.quiet.on,
        from: isClock(change.from) ? change.from : s.quiet.from,
        to: isClock(change.to) ? change.to : s.quiet.to,
      };
      write('quiet', JSON.stringify(quiet));
      return { quiet };
    }),
  setPreviewReload: (previewReload) => {
    write('previewReload', previewReload ? 'on' : 'off');
    set({ previewReload });
  },
}));

/** First run is offered once per browser (docs/17 §6). */
export const firstRunDone = (): boolean => read('firstRun') === 'done';
export const markFirstRunDone = (): void => write('firstRun', 'done');
