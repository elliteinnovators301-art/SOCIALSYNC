import type { Metadata } from "next";
import { NgoProfileVerification } from "@/features/ngo/components/NgoProfileVerification";

export const metadata: Metadata = { title: "NGO Profile & Verification" };
export default function NgoProfilePage() {
  return <NgoProfileVerification />;
}
