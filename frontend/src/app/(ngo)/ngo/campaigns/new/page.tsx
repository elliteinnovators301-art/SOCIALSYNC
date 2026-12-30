import type { Metadata } from "next";
import { CampaignEditor } from "@/features/ngo/components/CampaignEditor";

export const metadata: Metadata = { title: "Create Campaign" };
export default function NewCampaignPage() {
  return <CampaignEditor />;
}
