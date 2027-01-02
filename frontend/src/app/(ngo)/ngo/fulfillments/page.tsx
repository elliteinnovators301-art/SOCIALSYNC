import type { Metadata } from "next";
import { Suspense } from "react";
import { FulfillmentManagement } from "@/features/ngo/components/FulfillmentManagement";

export const metadata: Metadata = {
  title: "Fulfillments",
};

export default function NgoFulfillmentsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl border border-surface-line bg-white" />
      }
    >
      <FulfillmentManagement />
    </Suspense>
  );
}
