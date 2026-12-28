"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { donorApi } from "../services/donor.api";

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Cryptographic-safe fallback for older jsdom / browser environments
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Manages a stable UUID `Idempotency-Key` for one donation attempt.
 * Keeps the exact same key on retry/double-click; rotates only when `resetKey()`
 * is called explicitly to begin a brand-new donation intent.
 */
export function useIdempotencyKey() {
  const keyRef = useRef<string | null>(null);
  if (!keyRef.current) {
    keyRef.current = generateUuid();
  }

  const getKey = useCallback((): string => {
    if (!keyRef.current) {
      keyRef.current = generateUuid();
    }
    return keyRef.current;
  }, []);

  const resetKey = useCallback((): string => {
    const next = generateUuid();
    keyRef.current = next;
    return next;
  }, []);

  return { getKey, resetKey };
}

/** Fetches the authenticated donor's unread notification count cleanly (non-blocking). */
export function useUnreadNotificationCount(enabled = true) {
  const [unreadCount, setUnreadCount] = useState<number>(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    donorApi
      .getUnreadNotificationCount()
      .then((res) => {
        if (active && typeof res.data?.unreadCount === "number") {
          setUnreadCount(res.data.unreadCount);
        }
      })
      .catch(() => {
        // Non-blocking indicator: fail silently without disrupting workspace.
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return unreadCount;
}
