import type { Metadata } from "next";
import { NotificationProvider } from "@/features/notifications/context/NotificationProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "SOCIALSYNC — NGO Coordination & Impact Platform",
    template: "%s | SOCIALSYNC",
  },
  description:
    "Connecting Needs. Creating Impact. Discover verified NGOs, transparent campaigns, and volunteer opportunities on SOCIALSYNC.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans bg-slate-50 text-navy-950">
        <AuthProvider>
          <NotificationProvider>{children}</NotificationProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
