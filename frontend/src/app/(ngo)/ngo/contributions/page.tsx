import type { Metadata } from "next";
import { ContributionsManagement } from "@/features/ngo/components/ContributionsManagement";

export const metadata: Metadata = {
  title: "Contributions",
};

export default function NgoContributionsPage() {
  return <ContributionsManagement />;
}
