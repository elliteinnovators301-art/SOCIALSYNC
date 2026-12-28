import type { CampaignCategory, PublicCampaignDto } from "@/types/public.types";

export const CATEGORY_LABELS: Record<CampaignCategory, string> = {
  HEALTHCARE: "Healthcare",
  EDUCATION: "Education",
  FOOD_RELIEF: "Food Relief",
  SHELTER: "Shelter",
  ENVIRONMENT: "Environment",
  DISASTER_RELIEF: "Disaster Relief",
  WOMEN_EMPOWERMENT: "Women Empowerment",
  OTHER: "Community",
};

const CATEGORY_FALLBACK_IMAGES: Record<CampaignCategory, string> = {
  HEALTHCARE: "/images/volunteers/field-health.jpg",
  EDUCATION: "/images/campaigns/education-kits.jpg",
  FOOD_RELIEF: "/images/campaigns/food-relief.jpg",
  SHELTER: "/images/hero/community-hero.jpg",
  ENVIRONMENT: "/images/auth/register-volunteers.jpg",
  DISASTER_RELIEF: "/images/campaigns/food-relief.jpg",
  WOMEN_EMPOWERMENT: "/images/auth/login-community.jpg",
  OTHER: "/images/campaigns/clean-water.jpg",
};

export function isSafeDisplayImageUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith("/images/") || trimmed.startsWith("/uploads/")) {
    return !trimmed.includes("..") && !trimmed.includes("\\");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function getCampaignCoverUrl(
  campaign: Pick<PublicCampaignDto, "images" | "category">
): string {
  const cover =
    campaign.images?.find((img) => img.isCover)?.url ??
    campaign.images?.[0]?.url;
  if (isSafeDisplayImageUrl(cover)) {
    return cover;
  }
  return (
    CATEGORY_FALLBACK_IMAGES[campaign.category] ??
    "/images/campaigns/clean-water.jpg"
  );
}

export function getNgoCoverFallback(index = 0): string {
  const pool = [
    "/images/campaigns/clean-water.jpg",
    "/images/campaigns/education-kits.jpg",
    "/images/campaigns/food-relief.jpg",
    "/images/volunteers/field-health.jpg",
  ];
  return pool[Math.abs(index) % pool.length];
}

export function formatMinorCurrency(
  amountMinor: number,
  currency = "INR"
): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency.toUpperCase(),
      maximumFractionDigits: 0,
    }).format(major);
  } catch {
    return `${currency.toUpperCase()} ${major.toLocaleString("en-IN")}`;
  }
}

export function formatShortDate(isoDate: string | undefined): string {
  if (!isoDate) return "—";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function computeProgressPercent(
  raisedMinor: number,
  goalMinor: number
): number {
  if (!goalMinor || goalMinor <= 0) return 0;
  return Math.min(100, Math.round((Math.max(0, raisedMinor) / goalMinor) * 100));
}

export function humanizeLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
