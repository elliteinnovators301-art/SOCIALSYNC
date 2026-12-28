import Link from "next/link";
import { Calendar, MapPin } from "lucide-react";
import {
  CATEGORY_LABELS,
  computeProgressPercent,
  formatMinorCurrency,
  formatShortDate,
  getCampaignCoverUrl,
} from "@/lib/format";
import type { PublicCampaignDto } from "@/types/public.types";
import { ProgressBar, VerificationBadge } from "./ProgressAndBadge";

export function CampaignCard({
  campaign,
  ngoName,
  isNgoVerified = true,
}: {
  campaign: PublicCampaignDto;
  ngoName?: string;
  isNgoVerified?: boolean;
}) {
  const coverUrl = getCampaignCoverUrl(campaign);
  const progress = computeProgressPercent(
    campaign.totalRaisedMinor,
    campaign.goalAmountMinor
  );
  const categoryLabel = CATEGORY_LABELS[campaign.category] ?? "Community";

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-surface-line bg-white transition hover:border-forest-200 hover:shadow-card">
      <Link
        href={`/campaigns/${campaign.id}`}
        className="relative aspect-[16/10] w-full overflow-hidden bg-surface-soft"
      >
        <img
          src={coverUrl}
          alt={campaign.images?.[0]?.altText || `${campaign.title} cover image`}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
        <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-ink-900">
          {categoryLabel}
        </span>
      </Link>

      <div className="flex flex-1 flex-col p-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="truncate text-xs font-semibold text-tealbrand-700">
            {ngoName || "Verified Partner NGO"}
          </p>
          {isNgoVerified && <VerificationBadge status="VERIFIED" />}
        </div>

        <h3 className="text-lg font-bold leading-snug text-ink-900 line-clamp-2">
          <Link
            href={`/campaigns/${campaign.id}`}
            className="hover:text-forest-700 transition"
          >
            {campaign.title}
          </Link>
        </h3>

        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-500">
          {campaign.summary}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-500">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {campaign.location.city}, {campaign.location.state}
          </span>
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            Ends {formatShortDate(campaign.endDate)}
          </span>
        </div>

        <div className="mt-auto pt-5 space-y-2.5">
          <ProgressBar percent={progress} label={`${campaign.title} progress`} />
          <div className="flex items-end justify-between text-xs">
            <div>
              <span className="text-sm font-bold text-ink-900">
                {formatMinorCurrency(campaign.totalRaisedMinor, campaign.currency)}
              </span>
              <span className="ml-1 text-ink-500">
                of {formatMinorCurrency(campaign.goalAmountMinor, campaign.currency)}
              </span>
            </div>
            <span className="font-semibold text-forest-700">{progress}%</span>
          </div>

          <Link
            href={`/campaigns/${campaign.id}`}
            className="mt-3 flex w-full items-center justify-center rounded-xl border border-surface-line bg-surface-soft px-4 py-2.5 text-sm font-semibold text-ink-900 transition hover:border-forest-600 hover:bg-forest-600 hover:text-white"
          >
            View Details
          </Link>
        </div>
      </div>
    </article>
  );
}
