"use client";

import { useContext } from "react";
import { NotificationContext } from "../context/NotificationProvider";
import type { NotificationContextValue } from "../types/notification.types";

export function useOptionalNotifications(): NotificationContextValue | null {
  return useContext(NotificationContext);
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider"
    );
  }
  return ctx;
}
