import type { Metadata } from "next";
import { Suspense } from "react";
import { ShiftScheduling } from "@/features/ngo/components/ShiftScheduling";

export const metadata: Metadata = { title: "Shift Creation & Scheduling" };
export default function NgoShiftsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-3xl border border-surface-line bg-white" />
      }
    >
      <ShiftScheduling />
    </Suspense>
  );
}
