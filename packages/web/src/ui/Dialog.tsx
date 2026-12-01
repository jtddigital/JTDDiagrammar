import { useEffect, useRef, type ReactNode } from 'react';

/** A modal dialog on the platform's `<dialog>`: focus held inside, Escape closes, the page behind inert. */
export function Dialog({ title, onClose, children, footer, wide }: { title: string; onClose(): void; children: ReactNode; footer: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog" data-wide={wide || undefined} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())}>
      <header className="dialog__header cluster">
        <h2 className="dialog__title">{title}</h2>
        <button type="button" className="btn push-right" data-variant="ghost" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="dialog__body stack">{children}</div>
      <footer className="dialog__footer cluster">{footer}</footer>
    </dialog>
  );
}
