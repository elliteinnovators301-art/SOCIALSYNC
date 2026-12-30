import type { Metadata } from "next";
import { DonationManagement } from "@/features/ngo/components/DonationManagement";

export const metadata: Metadata = { title: "Donation Management" };
export default function NgoDonationsPage() {
  return <DonationManagement />;
}
