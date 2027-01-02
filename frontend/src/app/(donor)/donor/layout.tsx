import type { Metadata } from "next";
import React from "react";
import { DonorLayoutClient } from "@/features/donor/components/DonorLayoutClient";

export const metadata: Metadata = {
  title: "Donor Workspace",
};

export default function DonorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <DonorLayoutClient>{children}</DonorLayoutClient>;
}
