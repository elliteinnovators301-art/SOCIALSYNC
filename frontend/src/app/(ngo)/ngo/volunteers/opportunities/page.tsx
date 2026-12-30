import type { Metadata } from "next";
import { OpportunityManagement } from "@/features/ngo/components/OpportunityManagement";

export const metadata: Metadata = { title: "Volunteer Opportunity Management" };
export default function NgoOpportunitiesPage() {
  return <OpportunityManagement />;
}
