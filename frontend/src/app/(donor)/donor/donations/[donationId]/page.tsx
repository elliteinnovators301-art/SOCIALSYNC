"use client";

import { useParams } from "next/navigation";
import { DonationReceipt } from "@/features/donor/components/DonationReceipt";

export default function DonorDonationDetailPage() {
  const params = useParams<{ donationId: string }>();
  const donationId =
    typeof params?.donationId === "string" ? params.donationId : "";
  return <DonationReceipt donationId={donationId} />;
}
