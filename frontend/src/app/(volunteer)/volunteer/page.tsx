import type { Metadata } from "next";
import { VolunteerDashboard } from "@/features/volunteer/components/VolunteerDashboard";

export const metadata: Metadata = {
  title: "Volunteer Dashboard",
};

export default function VolunteerDashboardPage() {
  return <VolunteerDashboard />;
}
