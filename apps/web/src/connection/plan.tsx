// A setup plan as it is shown before anything is written (docs/06 §7): its lines, warnings, why it is
// blocked, the commands it runs (level 3), the difference of each file, and the approve and cancel
// buttons. The connection wizard, the contract section and the guard hook all show their plans here.
import { commandFailedAt, commandFailedBackedUp, type SetupNote, type SetupPlan } from '@seyir/core';
import { ApiError } from '../api.ts';
import { useT } from '../i18n.ts';
import { Button, ScrollBox, ToneIcon } from '../ui.tsx';

export function Notes({
  notes,
  tone,
  testId,
  pre = false,
}: {
  notes: readonly SetupNote[];
  tone: 'info' | 'wait' | 'bad';
  testId: string;
  /** Keeps the line breaks: a part to paste by hand is several lines. */
  pre?: boolean;
}) {
  if (notes.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" data-testid={testId}>
      {notes.map((n) => (
        <li key={`${n.key}:${n.text}`} className="flex items-start gap-2">
          <ToneIcon tone={tone} className="mt-[3px]" />
          <span className={`[overflow-wrap:anywhere] ${pre ? 'whitespace-pre-wrap' : ''}`}>{n.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A unified difference, line by line, as text; added and removed lines are marked by sign and colour. */
function Diff({ text, label, testId }: { text: string; label: string; testId: string }) {
  const lines = text.split('\n');
  return (
    <ScrollBox
      label={label}
      className="max-h-80 overflow-auto rounded-md border border-line bg-panel-2"
      testId={testId}
    >
      <pre className="w-max min-w-full p-2 font-mono text-[12px] leading-5">
        {lines.map((l, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed text
            key={i}
            className={`block ${l.startsWith('+') && !l.startsWith('+++') ? 'text-good' : l.startsWith('-') && !l.startsWith('---') ? 'text-bad' : ''}`}
          >
            {l === '' ? ' ' : l}
          </span>
        ))}
      </pre>
    </ScrollBox>
  );
}

/** A value a command reads from its input, by its name in words: the port, or the connection key. */
function stdinName(name: string): 'ui.setup.stdin.port' | 'ui.setup.stdin.token' {
  return name === 'port' ? 'ui.setup.stdin.port' : 'ui.setup.stdin.token';
}

/**
 * The commands of a level 3 plan, in the order they run, as text to read or copy: each with what it
 * does, and the values it reads from its input (by name only; the key is never on screen).
 */
function Commands({ plan, prefix }: { plan: SetupPlan; prefix: string }) {
  const t = useT();
  const commands = plan.commands ?? [];
  if (commands.length === 0 || plan.blocked) return null;
  return (
    <div className="flex flex-col gap-2" data-testid={`${prefix}-commands`} data-by={plan.commandsBy ?? 'engine'}>
      <p className="font-medium">
        {plan.commandsBy === 'person' ? t('ui.setup.commandsByPerson') : t('ui.setup.commands')}
      </p>
      <ol className="flex flex-col gap-2">
        {commands.map((c) => (
          <li key={c.text} className="flex flex-col gap-1" data-testid={`${prefix}-command`}>
            <code className="rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[12px] break-all select-all">
              {c.text}
            </code>
            <span className="text-[12px] text-muted [overflow-wrap:anywhere]">{c.note.text}</span>
            {c.stdin && c.stdin.length > 0 && (
              <span className="text-[12px] text-muted" data-testid={`${prefix}-command-stdin`}>
                {t('ui.setup.stdin', { names: c.stdin.map((n) => t(stdinName(n))).join(', ') })}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * What the person does by hand (the other agents, decision 0032 annex 11): after the write, as
 * approving the new hooks in the agent; or, when the plan is blocked, the part to add in its place.
 */
export function After({ plan, prefix }: { plan: SetupPlan; prefix: string }) {
  const t = useT();
  const after = plan.after ?? [];
  if (after.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-testid={`${prefix}-after`}>
      <p className="font-medium">{t(plan.blocked ? 'ui.setup.afterBlocked' : 'ui.setup.after')}</p>
      <Notes notes={after} tone="info" testId={`${prefix}-after-notes`} pre />
    </div>
  );
}

/**
 * A plan as it is shown before anything is written: its lines, warnings, why it is blocked, the
 * commands it runs (level 3), the difference of each file, and the approve and cancel buttons.
 * `prefix` names the test ids.
 */
export function PlanShown({
  plan,
  prefix,
  writing,
  danger,
  nothing,
  onApply,
  onCancel,
}: {
  plan: SetupPlan;
  prefix: string;
  writing: boolean;
  danger: boolean;
  nothing: string;
  onApply: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3" data-testid={`${prefix}-plan-view`}>
      <Notes notes={plan.summary} tone="info" testId={`${prefix}-summary`} />
      <Notes notes={plan.warnings} tone="wait" testId={`${prefix}-warnings`} />
      {plan.blocked && <Notes notes={[plan.blocked]} tone="bad" testId={`${prefix}-blocked`} />}
      <After plan={plan} prefix={prefix} />
      <Commands plan={plan} prefix={prefix} />
      {plan.changes
        .filter((c) => c.diff !== '')
        .map((c) => (
          <div key={c.file} className="flex flex-col gap-1" data-testid={`${prefix}-change`}>
            <p className="font-mono text-[12px] break-all text-muted">
              {c.created ? t('ui.setup.newFile', { file: c.file }) : c.file}
            </p>
            <Diff text={c.diff} label={c.file} testId={`${prefix}-diff`} />
          </div>
        ))}
      {plan.planId === undefined && !plan.blocked && (plan.commands ?? []).length === 0 && (
        <p data-testid={`${prefix}-nothing`}>{nothing}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {plan.planId !== undefined && !plan.blocked && (
          <Button kind={danger ? 'danger' : 'primary'} onClick={onApply} disabled={writing} testId={`${prefix}-apply`}>
            {writing ? t('ui.setup.writing') : t('ui.setup.apply')}
          </Button>
        )}
        <Button kind="quiet" onClick={onCancel} disabled={writing} testId={`${prefix}-cancel`}>
          {t('ui.setup.cancel')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The message for a write that did not happen: the file changed after the plan, a level 3 command
 * failed (the files were then left alone), or a file could not be written.
 */
export function writeProblem(err: unknown, t: ReturnType<typeof useT>, plan?: SetupPlan): string {
  const changed = err instanceof ApiError && err.status === 409;
  if (changed) return t('ui.setup.changed');
  const at = err instanceof ApiError && err.status === 503 ? commandFailedAt(err.detail) : undefined;
  const command = at === undefined ? undefined : plan?.commands?.[at];
  if (!command) return t('ui.setup.writeFailed');
  // The agent's files were copied before the commands ran: the message says so.
  const backedUp = err instanceof ApiError && commandFailedBackedUp(err.detail);
  return t(backedUp ? 'ui.setup.commandFailed.backup' : 'ui.setup.commandFailed', { command: command.text });
}
