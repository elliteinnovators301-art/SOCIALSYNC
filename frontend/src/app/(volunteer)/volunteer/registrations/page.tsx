import type { Metadata } from "next";
import { MyRegistrationsAttendance } from "@/features/volunteer/components/MyRegistrationsAttendance";

export const metadata: Metadata = {
  title: "My Registrations & Attendance",
};

export default function VolunteerRegistrationsPage() {
  return <MyRegistrationsAttendance />;
}
