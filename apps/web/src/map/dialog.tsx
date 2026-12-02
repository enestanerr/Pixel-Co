// A modal viewer (the code and diff viewers): the browser's own dialog, so focus stays inside it,
// Escape closes it and the page behind is inert. Closing gives focus back to what opened it, unless the person has already moved it on.
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { closeAndReturnFocus } from '../focus.ts';
import { useT } from '../i18n.ts';
import { Button, ScrollBox } from '../ui.tsx';

export function Viewer({
  title,
  aside,
  onClose,
  testId,
  children,
}: {
  title: string;
  aside?: ReactNode;
  onClose: () => void;
  /** The dialog's test id; its close button is `<testId>-close`, its scrolling body `<testId>-body`. */
  testId: string;
  children: ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    if (dialog && !dialog.open) dialog.showModal();
    return () => closeAndReturnFocus(dialog, opener);
  }, []);
  return (
    <dialog
      ref={ref}
      className="viewer w-[min(64rem,calc(100vw-2rem))]"
      aria-labelledby={titleId}
      onClose={onClose}
      data-testid={testId}
    >
      <div className="flex max-h-[calc(100vh-3rem)] flex-col">
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2">
          <h2 id={titleId} className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">
            {title}
          </h2>
          {aside}
          <Button kind="quiet" onClick={() => ref.current?.close()} testId={`${testId}-close`}>
            {t('ui.map.close')}
          </Button>
        </header>
        <ScrollBox label={title} className="min-h-0 flex-1 overflow-auto px-4 py-3" testId={`${testId}-body`}>
          {children}
        </ScrollBox>
      </div>
    </dialog>
  );
}
