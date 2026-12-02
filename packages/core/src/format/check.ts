// The format guard's unit (docs/06 §8): what one record from an agent channel looked like to its
// adapter. A check carries names only (the event name, a missing field's name), never a value,
// so it can be counted, kept and shown without passing through the secret filter.

export interface FormatCheck {
  /** The event name the record carries (a hook event, an OTLP event name, `statusline`). */
  name?: string;
  /** The adapter does not know this name. */
  unknown?: true;
  /** The first required field the record lacks. */
  missing?: string;
  /** The body could not be read at all. */
  invalid?: 'json' | 'content-type' | 'size';
}

/** A record is recognised when its name is known and nothing it needs is missing. */
export function isRecognized(c: FormatCheck): boolean {
  return c.name !== undefined && c.unknown !== true && c.missing === undefined && c.invalid === undefined;
}

const NAME = /^[A-Za-z0-9_.:-]{1,64}$/;

/**
 * A name from the agent as it may be shown: event and field names are short identifiers;
 * anything else (a long or odd string) is replaced, so an unexpected payload cannot put free
 * text into the health report.
 */
export function safeName(name: string): string {
  return NAME.test(name) ? name : '<?>';
}
