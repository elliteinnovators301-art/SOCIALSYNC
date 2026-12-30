import type { Metadata } from "next";
import { VolunteerRegistrationsAdmin } from "@/features/ngo/components/VolunteerRegistrationsAdmin";

export const metadata: Metadata = { title: "Volunteer Registrations & Attendance" };
export default function NgoRegistrationsPage() {
  return <VolunteerRegistrationsAdmin />;
}
