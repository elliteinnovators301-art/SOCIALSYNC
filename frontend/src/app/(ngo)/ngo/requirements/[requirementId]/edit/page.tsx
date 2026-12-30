import type { Metadata } from "next";
import { RequirementEditor } from "@/features/ngo/components/RequirementEditor";

export const metadata: Metadata = { title: "Edit Requirement" };
export default async function EditRequirementPage({
  params,
}: {
  params: Promise<{ requirementId: string }>;
}) {
  const { requirementId } = await params;
  return <RequirementEditor requirementId={requirementId} />;
}
