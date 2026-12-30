"use client";

import { useEffect, useState } from "react";
import { volunteerApi } from "../services/volunteer.api";

/** Fetches the authenticated volunteer's unread notification count (non-blocking). */
export function useVolunteerUnreadCount(enabled = true) {
  const [unreadCount, setUnreadCount] = useState<number>(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    volunteerApi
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
