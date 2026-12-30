import type { Metadata } from "next";
import { CampaignManagement } from "@/features/ngo/components/CampaignManagement";

export const metadata: Metadata = { title: "Campaign Management" };
export default function NgoCampaignsPage() {
  return <CampaignManagement />;
}
