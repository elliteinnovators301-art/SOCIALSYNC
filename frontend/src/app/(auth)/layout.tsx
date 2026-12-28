import React from "react";

/**
 * Each auth route renders its own tailored `AuthSplitFrame` so every
 * authentication screen has its own purposeful editorial photograph.
 */
export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <>{children}</>;
}
