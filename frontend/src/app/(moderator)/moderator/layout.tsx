import React from "react";
import { ModeratorLayoutClient } from "@/features/moderator/components/ModeratorLayoutClient";

export const metadata = {
  title: "SOCIALSYNC — Moderator Workspace",
};

export default function ModeratorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <ModeratorLayoutClient>{children}</ModeratorLayoutClient>;
}
