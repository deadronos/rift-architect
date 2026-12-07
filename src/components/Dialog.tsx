import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const openDialogStack: HTMLElement[] = [];

function setInert(element: HTMLElement, inert: boolean) {
  element.inert = inert;
  if (inert) element.setAttribute('aria-hidden', 'true');
  else element.removeAttribute('aria-hidden');
}

function syncDialogInert() {
  const top = openDialogStack.at(-1);
  const shell = document.getElementById('app-shell');
  if (shell) setInert(shell, Boolean(top));
  for (const panel of openDialogStack) setInert(panel, panel !== top);
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export interface DialogProps {
  open?: boolean;
  onClose: () => void;
  labelledBy: string;
  describedBy?: string;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  closeOnEscape?: boolean;
  closeOnBackdrop?: boolean;
  backdropClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({
  open = true,
  onClose,
  labelledBy,
  describedBy,
  initialFocusRef,
  closeOnEscape = true,
  closeOnBackdrop = true,
  backdropClassName = 'fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4',
  panelClassName = '',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openDialogStack.push(panel);
    const target =
      initialFocusRef?.current && panel.contains(initialFocusRef.current)
        ? initialFocusRef.current
        : (getFocusableElements(panel)[0] ?? panel);
    target.focus({ preventScroll: true });
    syncDialogInert();

    return () => {
      const idx = openDialogStack.lastIndexOf(panel);
      if (idx !== -1) openDialogStack.splice(idx, 1);
      syncDialogInert();
      const top = openDialogStack.at(-1);
      if (previousFocus?.isConnected && (!top || top.contains(previousFocus))) {
        previousFocus.focus({ preventScroll: true });
      } else if (top && !top.contains(document.activeElement)) {
        (getFocusableElements(top)[0] ?? top).focus({ preventScroll: true });
      }
    };
  }, [open, initialFocusRef]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel || openDialogStack.at(-1) !== panel) return;

      if (event.key === 'Escape') {
        if (!closeOnEscape) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab') {
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          event.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || active === panel || !panel.contains(active)) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (active === last || !panel.contains(active)) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, closeOnEscape]);

  if (!open) return null;

  return createPortal(
    <div
      className={backdropClassName}
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};
