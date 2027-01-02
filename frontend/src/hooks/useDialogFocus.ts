"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.getAttribute("aria-disabled") === "true") return false;
    return el.tabIndex !== -1;
  });
}

function isDisabledControl(el: HTMLElement): boolean {
  return (
    "disabled" in el &&
    Boolean((el as { disabled?: boolean }).disabled)
  );
}

export interface UseDialogFocusOptions {
  /** Whether the dialog/drawer is currently open. */
  open: boolean;
  /** Preferred element to receive initial focus when mounted and enabled. */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Manages accessible dialog/drawer focus lifecycle without external dependencies:
 * - Captures the previously focused element when opening.
 * - Moves focus to `initialFocusRef` (if inside container and enabled) or first focusable control.
 * - Traps `Tab` and `Shift+Tab` inside `containerRef` (handles single & dynamic controls).
 * - Restores focus to the original trigger on close or unmount while open.
 */
let openDialogLockCount = 0;
let prevBodyOverflow = "";

function acquireScrollLock(): () => void {
  if (typeof document === "undefined") return () => {};
  if (openDialogLockCount === 0) {
    prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openDialogLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openDialogLockCount = Math.max(0, openDialogLockCount - 1);
    if (openDialogLockCount === 0) {
      document.body.style.overflow = prevBodyOverflow;
    }
  };
}

export function useDialogFocus<T extends HTMLElement>(
  containerRef: RefObject<T | null>,
  { open, initialFocusRef }: UseDialogFocusOptions
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const active = document.activeElement;
      previousFocusRef.current = active instanceof HTMLElement ? active : null;

      const preferred = initialFocusRef?.current;
      const container = containerRef.current;

      if (
        preferred &&
        container?.contains(preferred) &&
        !isDisabledControl(preferred) &&
        preferred.getAttribute("aria-disabled") !== "true"
      ) {
        preferred.focus();
      } else if (container) {
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) {
          focusables[0].focus();
        } else {
          container.focus();
        }
      }
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const restoreTarget = previousFocusRef.current;
      previousFocusRef.current = null;
      if (restoreTarget && restoreTarget.isConnected) {
        restoreTarget.focus();
      }
    }
  }, [open, containerRef, initialFocusRef]);

  useEffect(() => {
    if (!open) return;
    return acquireScrollLock();
  }, [open]);

  // Restore focus if consumer unmounts the dialog directly while open
  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const restoreTarget = previousFocusRef.current;
        previousFocusRef.current = null;
        if (restoreTarget && restoreTarget.isConnected) {
          restoreTarget.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (focusables.length === 1) {
        event.preventDefault();
        first.focus();
        return;
      }

      if (event.shiftKey) {
        if (!active || active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, containerRef]);
}
