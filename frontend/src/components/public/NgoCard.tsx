import Link from "next/link";
import { MapPin } from "lucide-react";
import {
  getNgoCoverFallback,
  humanizeLabel,
  isSafeDisplayImageUrl,
} from "@/lib/format";
import type { PublicNgoDto } from "@/types/public.types";
import { VerificationBadge } from "./ProgressAndBadge";

export function NgoCard({
  ngo,
  index = 0,
}: {
  ngo: PublicNgoDto;
  index?: number;
}) {
  const coverUrl = getNgoCoverFallback(index);
  const initials = ngo.organizationName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-surface-line bg-white transition hover:border-forest-200 hover:shadow-card">
      <div className="relative h-36 w-full overflow-hidden bg-surface-soft">
        <img
          src={coverUrl}
          alt={`Illustrative showcase cover for ${ngo.organizationName}`}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
      </div>

      <div className="relative flex flex-1 flex-col px-5 pb-5 pt-9">
        <div className="absolute -top-7 left-5 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-forest-600 text-base font-bold text-white shadow-sm">
          {isSafeDisplayImageUrl(ngo.logoUrl) ? (
            <img
              src={ngo.logoUrl}
              alt={`${ngo.organizationName} logo`}
              className="h-full w-full object-cover"
            />
          ) : (
            <span>{initials || "NG"}</span>
          )}
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <VerificationBadge status={ngo.verificationStatus} />
        </div>

        <h3 className="text-lg font-bold text-ink-900 line-clamp-1">
          {ngo.organizationName}
        </h3>
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-ink-500">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {ngo.address.city}, {ngo.address.state}, {ngo.address.country}
        </p>

        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink-500">
          {ngo.description}
        </p>

        {ngo.focusAreas.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {ngo.focusAreas.slice(0, 3).map((area) => (
              <span
                key={area}
                className="rounded-full bg-surface-soft px-2.5 py-0.5 text-[11px] font-medium text-ink-700"
              >
                {humanizeLabel(area)}
              </span>
            ))}
          </div>
        )}

        <Link
          href={`/ngos/${ngo.id}`}
          className="mt-auto pt-5"
        >
          <span className="flex w-full items-center justify-center rounded-xl border border-surface-line bg-white px-4 py-2.5 text-sm font-semibold text-forest-700 transition hover:border-forest-600 hover:bg-forest-50">
            Explore NGO
          </span>
        </Link>
      </div>
    </article>
  );
}
