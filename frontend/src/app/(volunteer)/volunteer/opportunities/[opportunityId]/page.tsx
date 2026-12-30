import type { Metadata } from "next";
import { OpportunityDetails } from "@/features/volunteer/components/OpportunityDetails";

export const metadata: Metadata = {
  title: "Opportunity Details & Shift Selection",
};

export default async function OpportunityDetailsPage({
  params,
}: {
  params: Promise<{ opportunityId: string }>;
}) {
  const { opportunityId } = await params;
  return <OpportunityDetails opportunityId={opportunityId} />;
}
