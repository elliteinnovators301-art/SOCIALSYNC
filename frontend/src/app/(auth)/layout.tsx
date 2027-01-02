import type { Metadata } from "next";
import React from "react";

export const metadata: Metadata = {
  title: {
    default: "Account Access | SOCIALSYNC",
    template: "%s | SOCIALSYNC",
  },
  description:
    "Sign in, register, verify your email, or recover access to your SOCIALSYNC account.",
};

/**
 * Each auth route renders its own tailored `AuthSplitFrame` so every
 * authentication screen has its own purposeful editorial photograph.
 */
export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <>{children}</>;
}
