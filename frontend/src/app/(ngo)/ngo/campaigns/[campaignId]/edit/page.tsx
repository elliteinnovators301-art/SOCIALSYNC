import type { Metadata } from "next";
import { CampaignEditor } from "@/features/ngo/components/CampaignEditor";

export const metadata: Metadata = { title: "Edit Campaign" };
export default async function EditCampaignPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  return <CampaignEditor campaignId={campaignId} />;
}
