import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function SocialSyncLogo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/login"
      className="inline-flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-lg"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-lg font-bold tracking-tight text-navy-950">
          SOCIALSYNC
        </span>
        {!compact && (
          <span className="text-[11px] font-medium text-slate-500">
            Connecting Needs. Creating Impact.
          </span>
        )}
      </span>
    </Link>
  );
}
