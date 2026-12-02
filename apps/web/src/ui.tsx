// Small local building blocks (docs/17 §7) in Pixel-Co's language (decision 0043): flat surfaces on a
// black or white ground, no box inside a box, the chosen thing and the main action filled with ink,
// titles in the pixel face. No component library. Meaning is never colour alone: every tone has its
// own pixel sign (signs.tsx) and a word next to it.
import type { Tone } from '@seyir/core';
import type { ReactNode } from 'react';
import { Sign, TONE_SIGN } from './signs.tsx';

/** The tone's sign. Decorative unless a label is given; then it is read out as an image with that name. */
export function ToneIcon({
  tone,
  label,
  className = '',
  size = 16,
}: {
  tone: Tone;
  label?: string;
  className?: string;
  size?: number;
}) {
  return <Sign name={TONE_SIGN[tone]} size={size} className={className} {...(label === undefined ? {} : { label })} />;
}

/** 18 px: the pixel face has no whole-pixel grid, and below this its letters blur (B reads as 8). */
export const PIXEL_TITLE = 'font-pixel text-[18px] leading-6 text-ink';

export function Card({
  title,
  aside,
  children,
  testId,
  className = '',
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  testId: string;
  className?: string;
}) {
  return (
    <section className={`panel flex min-w-0 flex-col ${className}`} aria-label={title} data-testid={testId}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 pt-4 pb-1">
        <h2 className={PIXEL_TITLE}>{title}</h2>
        {aside}
      </header>
      <div className="min-w-0 flex-1 px-5 pt-2 pb-5">{children}</div>
    </section>
  );
}

export function Button({
  children,
  onClick,
  testId,
  kind = 'plain',
  disabled = false,
  pressed,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  testId: string;
  kind?: 'plain' | 'primary' | 'quiet' | 'danger';
  disabled?: boolean;
  pressed?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={`btn btn-${kind}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={label}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

/** A two-or-more way switch (Sade | Uzman, TR | EN). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  testId,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
  testId: string;
}) {
  return (
    <fieldset className="seg" data-testid={testId}>
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          data-testid={`${testId}-${o.value}`}
          className="seg-opt"
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * A filled bar for a share (0–100), drawn as a row of pixel cells in its tone's accent, like the
 * building's meters; the number is always written next to it.
 */
export function Bar({ pct, tone = 'work', label }: { pct: number; tone?: Tone; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const fill =
    tone === 'bad'
      ? 'bg-red'
      : tone === 'wait' || tone === 'risk'
        ? 'bg-yellow'
        : tone === 'good'
          ? 'bg-green'
          : 'bg-blue';
  return (
    <div className="pixel-bar relative h-3 w-full">
      <meter className="sr-only" aria-label={label} min={0} max={100} value={Math.round(clamped)} />
      <div className={`pixel-bar-fill h-full ${fill}`} style={{ width: `${clamped}%` }} aria-hidden="true" />
    </div>
  );
}

/** A box that scrolls: a named region the keyboard can reach and scroll (WCAG 2.1.1). */
export function ScrollBox({
  label,
  className,
  testId,
  children,
}: {
  label: string;
  className: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus so the keys can scroll it
    <section aria-label={label} tabIndex={0} className={className} data-testid={testId}>
      {children}
    </section>
  );
}

export function Empty({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <p className="py-2 text-muted" data-testid={testId}>
      {children}
    </p>
  );
}
