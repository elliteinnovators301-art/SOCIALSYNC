import type { Metadata } from "next";
import { ShiftScheduling } from "@/features/ngo/components/ShiftScheduling";

export const metadata: Metadata = { title: "Shift Creation & Scheduling" };
export default function NgoShiftsPage() {
  return <ShiftScheduling />;
}
