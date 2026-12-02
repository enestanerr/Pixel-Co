// The part of Claude Code's mod API this mod uses, copied by name and shape from the declarations
// Claude Code 2.1.329 writes (`.claude-plugin/types/claude-code/index.d.ts`), narrowed to what is
// called here (decision 0029 item 14). The repository type-checks the mod against this file; the
// check against Claude Code's own declarations is the live CNL-MOD run. Types only: nothing here
// exists at run time but the global `h`, which the host provides.

// --- render trees ------------------------------------------------------------------------------

export type ThemeKey =
  | 'text'
  | 'inverseText'
  | 'inactive'
  | 'subtle'
  | 'suggestion'
  | 'remember'
  | 'success'
  | 'error'
  | 'warning'
  | 'merged'
  | 'claude'
  | 'permission'
  | 'planMode'
  | 'autoAccept'
  | 'promptBorder'
  | 'bashBorder'
  | 'ide'
  | 'diffAdded'
  | 'diffRemoved'
  | 'diffAddedDimmed'
  | 'diffRemovedDimmed'
  | 'diffAddedWord'
  | 'diffRemovedWord';
export type Color = ThemeKey | (string & {});
export type Space = number | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** A plain-data element; the host checks it against the surface's table. */
export type RenderElement = { readonly type: string; readonly props?: unknown; readonly children?: unknown };
export type RenderNode = RenderElement | string;
export type RenderChildren = RenderNode | number | boolean | null | undefined | readonly RenderChildren[];
export type ElementChildren = { children?: RenderChildren };
export type ElementConstructor<P> = (props: P & ElementChildren) => RenderElement;

export type BoxProps = {
  flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
  flexGrow?: number;
  flexShrink?: number;
  alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
  gap?: Space;
  columnGap?: Space;
  rowGap?: Space;
  marginTop?: Space;
  paddingLeft?: Space;
};

export type TextProps = {
  color?: Color;
  dimColor?: boolean;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  wrap?: 'wrap' | 'end' | 'middle' | 'truncate' | 'truncate-start' | 'truncate-middle' | 'truncate-end' | 'clip';
};

export type UiPressArgument = {
  plugin: string;
  element: string;
  requestId: string;
  surface: RenderSurface;
};

export type ButtonProps = {
  key?: string;
  label?: string;
  dimColor?: boolean;
  variant?: 'primary' | 'secondary';
  onPress: (e: UiPressArgument) => void;
};

export type LinkProps = { href: string; label?: string };

/** The elements every surface carries that this mod draws with. */
export type ElementTable = {
  Box: ElementConstructor<BoxProps>;
  Text: ElementConstructor<TextProps>;
  Button: ElementConstructor<ButtonProps>;
  Link: ElementConstructor<LinkProps>;
};

export type RenderSurface = 'terminal' | 'desktop' | 'mobile' | 'vscode';

export type RenderViewport = { columns: number; rows: number; isFullscreen?: boolean };

export type SiteScroll = { offset: number; bodyRows: number };

/** `ui.render` for `AbovePrompt`: this plugin's row of the band. */
export type AbovePromptRender = {
  surface: RenderSurface;
  component: 'AbovePrompt';
  requestId: string;
  plugin?: string;
  viewport?: RenderViewport;
  props: {
    hasSurvey: boolean;
    isCollapsed: boolean;
    isWorking: boolean;
    maxRows: number;
    bodyColumns: number;
    scroll: SiteScroll;
    view: unknown;
  };
};

/** `ui.render` for a `Pane` this plugin opened. */
export type PaneRender = {
  surface: RenderSurface;
  component: 'Pane';
  requestId: string;
  plugin?: string;
  viewport?: RenderViewport;
  props: {
    title: string;
    isFocused: boolean;
    bodyColumns: number;
    placement: 'dock' | 'inline' | 'widget';
    scroll: SiteScroll;
    view: unknown;
  };
};

export type RenderInput = AbovePromptRender | PaneRender;
export type RenderResult = RenderNode | null | undefined;

declare global {
  /** The JSX factory the host provides; the mod calls it directly (no JSX, decision 0029 item 14). */
  const h: (
    tag: string | ((props: never) => RenderNode | null | undefined),
    props: Record<string, unknown> | null | undefined,
    ...children: unknown[]
  ) => RenderNode | null | undefined;
  /** The plugin's version (`plugin.json`), written in by the build (`tools/build-plugin.ts`). */
  const __PLUGIN_VERSION__: string;
}

// --- events ------------------------------------------------------------------------------------

export type SessionStartInput = { cwd: string; surface: RenderSurface | null; isInteractive: boolean };
export type SessionStartResult = { cwd: string };

export type SessionContextUsage = { tokens?: number; window: number; percent?: number };
export type SessionRateLimit = { kind: string; percentUsed: number; resetsAt?: string };
export type SessionCost = { usd: number; hasUnknownPrice?: true };
export type UsageUnit = 'context' | 'rateLimits' | 'cost';

export type SessionMeasureInput = {
  context: SessionContextUsage;
  rateLimits: SessionRateLimit[];
  cost?: SessionCost;
  changed: UsageUnit[];
};
export type SessionMeasureResult = { changed: UsageUnit[] };

export type TurnCompleteInput = {
  turnId: string;
  agentId?: string;
  reason: 'answer' | 'aborted' | 'refusal' | 'error';
};
export type TurnCompleteResult = { text: string };

/** `classic.Notification`: the settings hook's JSON input. */
export type NotificationHookInput = {
  hook_event_name: 'Notification';
  session_id: string;
  message: string;
  title?: string;
  notification_type: string;
};
export type ClassicResult = { block?: unknown };

export type ToolCallInput = { tool: string; tool_use_id: string; [argument: string]: unknown };
export type ToolCallResult = { deny: string } | { result: unknown; isError?: boolean };

export type CommandRunInput = { command: string; args: string };
export type CommandRunResult = { text?: string; isTextDisplayOnly?: true };

export type HookEvents = {
  'session.start': { input: SessionStartInput; result: SessionStartResult };
  'session.measure': { input: SessionMeasureInput; result: SessionMeasureResult };
  'turn.complete': { input: TurnCompleteInput; result: TurnCompleteResult };
  'classic.Notification': { input: NotificationHookInput; result: ClassicResult };
  'tool.call': { input: ToolCallInput; result: ToolCallResult };
  'command.run': { input: CommandRunInput; result: CommandRunResult };
  'ui.render': { input: RenderInput; result: RenderResult };
};
export type HookEventName = keyof HookEvents;

export type Next<N extends HookEventName> = {
  (e: HookEvents[N]['input']): Promise<HookEvents[N]['result']>;
  readonly called?: boolean;
};

export type Hook<N extends HookEventName> = (
  $: EngineInterface,
  e: HookEvents[N]['input'],
  next: Next<N>,
) => HookEvents[N]['result'] | Promise<HookEvents[N]['result']>;

export type Registration<N extends HookEventName> = { readonly catch: (handler: Hook<N>) => void };

export type Matcher = Readonly<Record<string, string>>;

export type On = {
  <N extends HookEventName>(event: N, hook: Hook<N>): Registration<N>;
  <N extends HookEventName>(event: N, matcher: Matcher, hook: Hook<N>): Registration<N>;
};

export type PluginOptions = Readonly<Record<string, string | number | boolean | readonly string[]>>;

export type Register = (on: On, options: PluginOptions) => unknown;

// --- the engine interface ($) ------------------------------------------------------------------

export type HttpInit = { method?: string; headers?: Record<string, string>; body?: string };
export type HttpResponse = { status: number; ok: boolean; headers: Record<string, string>; text: string };

export type Timer = { cancel: () => void };
export type TimerCall = (ms: number, fn: () => void) => Timer;

export type CommandSpec = { name: string; description: string; immediate?: true };

export type PaneOpenArgs = { id: string; title?: string; focus?: true };
export type UiOpenResult = { isPlaced: true } | { isPlaced: false; reason: string };
export type UiPane = { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean };

export type PromptSubmitArgs = { text: string };
export type PromptSubmitResult = { text: string; drop?: undefined } | { drop: string; text?: undefined };

export type EngineInterface = {
  plugin: { name: string; root: string };
  ui: {
    invalidate: (event: 'ui.render') => void;
    resolve: (e: RenderInput) => ElementTable;
    open: (pane: PaneOpenArgs) => Promise<UiOpenResult>;
    panes: () => Promise<readonly UiPane[]>;
    /**
     * Asks in Claude Code's own question dialog; resolves to the label chosen or the text typed under
     * "Other". Rejects when dismissed, and in a `-p` run (no one to ask).
     */
    ask: (question: string, options?: readonly string[]) => Promise<string>;
  };
  command: { register: (command: CommandSpec) => Promise<{ command: string }> };
  prompt: { submit: (input: PromptSubmitArgs) => Promise<PromptSubmitResult> };
  session: { id: () => Promise<string>; cwd: () => Promise<string> };
  store: { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown) => Promise<void> };
  clock: { after: TimerCall; every: TimerCall };
  http: { fetch: (url: string, init?: HttpInit) => Promise<HttpResponse> };
};
