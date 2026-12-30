import type { Metadata } from "next";
import { VolunteerProfileForm } from "@/features/volunteer/components/VolunteerProfileForm";

export const metadata: Metadata = {
  title: "Skills & Availability Profile",
};

export default function VolunteerProfilePage() {
  return <VolunteerProfileForm />;
}
