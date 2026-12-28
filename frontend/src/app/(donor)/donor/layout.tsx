import React from "react";
import { DonorLayoutClient } from "@/features/donor/components/DonorLayoutClient";

export const metadata = {
  title: "SOCIALSYNC — Donor Workspace",
};

export default function DonorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <DonorLayoutClient>{children}</DonorLayoutClient>;
}
