import type { Metadata } from "next";
import { ImpactReporting } from "@/features/ngo/components/ImpactReporting";

export const metadata: Metadata = { title: "Impact Reporting" };
export default function NgoImpactReportsPage() {
  return <ImpactReporting />;
}
