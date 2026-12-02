// Giving focus back when a modal window closes (docs/17 §9): to what opened it, but only when focus
// was lost. The browser hands focus back itself when the dialog closes, and the window's own clean-up
// runs a moment later; by then the person may already be typing somewhere else, and pulling focus away
// from there would close a list under their hands.

/**
 * Whether focus was lost when a dialog closed: nothing has it, the page's body has it, or it is still
 * inside the closed dialog. Anywhere else, the person has moved it on.
 */
export function focusWasLost(
  active: Pick<Element, never> | null,
  body: Pick<Element, never> | null,
  dialog: Pick<Element, 'contains'> | null | undefined,
): boolean {
  if (active === null || active === body) return true;
  return dialog?.contains(active as Node) ?? false;
}

/** On closing: the dialog closed if it is still open, and focus back to the opener if it was lost. */
export function closeAndReturnFocus(dialog: HTMLDialogElement | null, opener: HTMLElement | undefined): void {
  if (dialog?.open) dialog.close();
  if (opener?.isConnected && focusWasLost(document.activeElement, document.body, dialog)) opener.focus();
}
