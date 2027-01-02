import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicNavbar } from "@/components/public/PublicNavbar";
import { AcceptInvitationView } from "@/features/ngo/components/AcceptInvitationView";

export const metadata: Metadata = {
  title: "Accept Invitation",
};

export default function AcceptInvitationCanonicalPage() {
  return (
    <div className="flex min-h-screen flex-col bg-surface-soft text-ink-900">
      <PublicNavbar />
      <main className="flex-1 container-page py-12 lg:py-16">
        <div className="mx-auto max-w-xl">
          <Suspense
            fallback={
              <div className="h-56 animate-pulse rounded-3xl border border-surface-line bg-white" />
            }
          >
            <AcceptInvitationView />
          </Suspense>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
