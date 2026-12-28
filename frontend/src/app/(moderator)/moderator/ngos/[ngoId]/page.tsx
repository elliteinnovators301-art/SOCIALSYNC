"use client";

import { useParams } from "next/navigation";
import { NgoVerificationDetails } from "@/features/moderator/components/NgoVerificationDetails";

export default function ModeratorNgoDetailPage() {
  const params = useParams<{ ngoId: string }>();
  const ngoId = typeof params?.ngoId === "string" ? params.ngoId : "";
  return <NgoVerificationDetails ngoId={ngoId} />;
}
