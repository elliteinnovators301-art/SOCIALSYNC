import type { Metadata } from "next";
import { ResourceRedistribution } from "@/features/ngo/components/ResourceRedistribution";

export const metadata: Metadata = { title: "Resource Inventory & Redistribution" };
export default function NgoResourcesPage() {
  return <ResourceRedistribution />;
}
