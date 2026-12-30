import type { Metadata } from "next";
import { VolunteerLayoutClient } from "@/features/volunteer/components/VolunteerLayoutClient";

export const metadata: Metadata = {
  title: {
    default: "Volunteer Workspace | SOCIALSYNC",
    template: "%s | Volunteer | SOCIALSYNC",
  },
  description:
    "Browse open volunteer opportunities, manage shift registrations, update your skills profile, and track verified service hours.",
};

export default function VolunteerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <VolunteerLayoutClient>{children}</VolunteerLayoutClient>;
}
