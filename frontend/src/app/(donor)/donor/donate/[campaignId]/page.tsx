"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AuthLoadingState } from "@/features/auth/components/AuthLoadingState";
import { SandboxDonationFlow } from "@/features/donor/components/SandboxDonationFlow";

export default function DonorDonatePage() {
  const params = useParams<{ campaignId: string }>();
  const campaignId =
    typeof params?.campaignId === "string" ? params.campaignId : "";
  return (
    <Suspense fallback={<AuthLoadingState label="Loading campaign…" />}>
      <SandboxDonationFlow campaignId={campaignId} />
    </Suspense>
  );
}
