"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Props = {
  labelledBy: string;
  describedBy?: string;
  children: ReactNode;
  onClose: () => void;
};

const focusableSelector = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])'
].join(",");

/**
 * A small modal primitive for Studio confirmations and the command palette.
 * Callers mount it only while open, keeping closed controls out of the
 * accessibility tree and allowing cleanup to restore the invoking focus.
 */
export function WorldStudioDialog({ labelledBy, describedBy, children, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const backdrop = backdropRef.current;
    const hiddenSiblings: Array<{
      element: HTMLElement;
      ariaHidden: string | null;
      inert: boolean;
    }> = [];

    // The dialog is intentionally rendered inline so it inherits the Studio
    // theme. Hide every sibling along its ancestor path rather than marking a
    // shared ancestor inert (which would also disable the dialog itself).
    let child: HTMLElement | null = backdrop;
    let parent = child?.parentElement ?? null;
    while (child && parent) {
      Array.from(parent.children).forEach((sibling) => {
        if (!(sibling instanceof HTMLElement) || sibling === child) return;
        hiddenSiblings.push({
          element: sibling,
          ariaHidden: sibling.getAttribute("aria-hidden"),
          inert: sibling.inert
        });
        sibling.setAttribute("aria-hidden", "true");
        sibling.inert = true;
      });
      child = parent;
      parent = parent.parentElement;
    }

    const preferred = dialog?.querySelector<HTMLElement>("[data-autofocus]");
    const first = dialog?.querySelector<HTMLElement>(focusableSelector);
    (preferred ?? first ?? dialog)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const firstFocusable = focusable[0] as HTMLElement;
      const lastFocusable = focusable[focusable.length - 1] as HTMLElement;
      if (event.shiftKey && document.activeElement === firstFocusable) {
        event.preventDefault();
        lastFocusable.focus();
      } else if (!event.shiftKey && document.activeElement === lastFocusable) {
        event.preventDefault();
        firstFocusable.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      hiddenSiblings.forEach(({ element, ariaHidden, inert }) => {
        if (ariaHidden === null) {
          element.removeAttribute("aria-hidden");
        } else {
          element.setAttribute("aria-hidden", ariaHidden);
        }
        element.inert = inert;
      });
      previousFocus?.focus();
    };
  }, []);

  return (
    <div ref={backdropRef} className="studio-dialog-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="studio-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  );
}
