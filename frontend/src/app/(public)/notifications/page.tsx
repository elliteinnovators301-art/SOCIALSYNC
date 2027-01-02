"use client";

import React from "react";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { AuthGuard } from "@/features/auth/components/AuthGuard";
import { NotificationCenter } from "@/features/notifications/components/NotificationCenter";

export default function NotificationsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-surface-soft">
      <PublicNavbar />
      <main className="container-page flex-1 py-8 sm:py-10">
        <AuthGuard>
          <NotificationCenter />
        </AuthGuard>
      </main>
      <PublicFooter />
    </div>
  );
}
