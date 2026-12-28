import type { Metadata } from "next";
import { AuthProvider } from "@/providers/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "SOCIALSYNC — Account Access",
  description:
    "Connecting Needs. Creating Impact. Sign in or create an account on the SOCIALSYNC NGO coordination platform.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans bg-slate-50 text-navy-950">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
