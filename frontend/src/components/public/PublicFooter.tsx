import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function PublicFooter() {
  return (
    <footer className="border-t border-surface-line bg-ink-950 text-slate-200">
      <div className="container-page py-14">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-600 text-white">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-lg font-bold tracking-tight text-white">
                SOCIALSYNC
              </span>
            </div>
            <p className="text-sm leading-relaxed text-slate-400">
              Connecting Needs. Creating Impact. A multi-NGO coordination
              platform designed for transparency, verified resource matching, and
              measurable community outcomes.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Explore
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/#about" className="text-slate-300 hover:text-white transition">
                  About SOCIALSYNC
                </Link>
              </li>
              <li>
                <Link href="/campaigns" className="text-slate-300 hover:text-white transition">
                  Campaigns
                </Link>
              </li>
              <li>
                <Link href="/#ngos" className="text-slate-300 hover:text-white transition">
                  NGOs
                </Link>
              </li>
              <li>
                <Link href="/transparency" className="text-slate-300 hover:text-white transition">
                  Public Transparency
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Account
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/login" className="text-slate-300 hover:text-white transition">
                  Login
                </Link>
              </li>
              <li>
                <Link href="/register" className="text-slate-300 hover:text-white transition">
                  Register
                </Link>
              </li>
              <li>
                <Link href="/forgot-password" className="text-slate-300 hover:text-white transition">
                  Password Recovery
                </Link>
              </li>
              <li>
                <Link href="/verify-email" className="text-slate-300 hover:text-white transition">
                  Email Verification
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Trust &amp; Policies
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/transparency#sandbox-notice" className="text-slate-300 hover:text-white transition">
                  Sandbox Donation Notice
                </Link>
              </li>
              <li>
                <span className="text-slate-400">Contact: support@socialsync.local</span>
              </li>
              <li>
                <span className="text-slate-400">Privacy Policy (Coming Soon)</span>
              </li>
              <li>
                <span className="text-slate-400">Terms &amp; Conditions (Coming Soon)</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-white/10 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SOCIALSYNC. Educational / Sandbox NGO Platform.</p>
          <p>Showcase photographs are illustrative artwork — not evidence of real beneficiaries.</p>
        </div>
      </div>
    </footer>
  );
}
