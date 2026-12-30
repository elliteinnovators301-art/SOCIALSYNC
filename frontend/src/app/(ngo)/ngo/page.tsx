import type { Metadata } from "next";
import { NgoDashboard } from "@/features/ngo/components/NgoDashboard";

export const metadata: Metadata = { title: "NGO Dashboard" };
export default function NgoDashboardPage() {
  return <NgoDashboard />;
}
