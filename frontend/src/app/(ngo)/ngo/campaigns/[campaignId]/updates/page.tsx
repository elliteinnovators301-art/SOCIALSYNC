import type { Metadata } from "next";
import { CampaignUpdatesManager } from "@/features/ngo/components/CampaignUpdatesManager";

export const metadata: Metadata = { title: "Campaign Progress & Updates" };
export default async function CampaignUpdatesPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  return <CampaignUpdatesManager campaignId={campaignId} />;
}
