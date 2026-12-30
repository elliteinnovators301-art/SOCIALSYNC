import type { Metadata } from "next";
import { RequirementEditor } from "@/features/ngo/components/RequirementEditor";

export const metadata: Metadata = { title: "Create Requirement" };
export default function NewRequirementPage() {
  return <RequirementEditor />;
}
