import type { Metadata } from "next";
import { RequirementsManagement } from "@/features/ngo/components/RequirementsManagement";

export const metadata: Metadata = { title: "Requirements Management" };
export default function NgoRequirementsPage() {
  return <RequirementsManagement />;
}
