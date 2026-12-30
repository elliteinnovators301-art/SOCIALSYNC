import type { Metadata } from "next";
import { NgoLayoutClient } from "@/features/ngo/components/NgoLayoutClient";

export const metadata: Metadata = {
  title: {
    default: "NGO Admin Workspace | SOCIALSYNC",
    template: "%s | NGO Admin | SOCIALSYNC",
  },
  description:
    "Manage campaigns, donations, volunteer opportunities, shifts, requirements, resources, expenses, and impact reporting.",
};

export default function NgoLayout({ children }: { children: React.ReactNode }) {
  return <NgoLayoutClient>{children}</NgoLayoutClient>;
}
