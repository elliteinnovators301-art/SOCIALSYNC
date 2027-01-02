import type { Metadata } from "next";
import { TeamManagement } from "@/features/ngo/components/TeamManagement";

export const metadata: Metadata = {
  title: "Team & Invitations",
};

export default function NgoTeamPage() {
  return <TeamManagement />;
}
