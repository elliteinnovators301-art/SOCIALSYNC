import type { Metadata } from "next";
import { VolunteerOpportunities } from "@/features/volunteer/components/VolunteerOpportunities";

export const metadata: Metadata = {
  title: "Volunteer Opportunities",
};

export default function VolunteerOpportunitiesPage() {
  return <VolunteerOpportunities />;
}
