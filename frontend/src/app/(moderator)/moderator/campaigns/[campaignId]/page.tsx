"use client";

import { useParams } from "next/navigation";
import { CampaignReviewDetails } from "@/features/moderator/components/CampaignReviewDetails";

export default function ModeratorCampaignDetailPage() {
  const params = useParams<{ campaignId: string }>();
  const campaignId =
    typeof params?.campaignId === "string" ? params.campaignId : "";
  return <CampaignReviewDetails campaignId={campaignId} />;
}
