import { z } from "zod";
import type {
  VolunteerMatchResult,
  VolunteerOpportunityDto,
  VolunteerProfileDto,
} from "../types/volunteer.types";

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DAY_OF_WEEK_LABELS: readonly string[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const SUGGESTED_VOLUNTEER_SKILLS: readonly string[] = [
  "first aid",
  "logistics",
  "teaching",
  "event coordination",
  "medical support",
  "community outreach",
  "fundraising",
  "data entry",
  "translation",
  "driving",
  "counseling",
  "food distribution",
];

export const availabilityWindowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: z.string().regex(HHMM_REGEX, "Use HH:mm format (e.g., 09:00)"),
    endTime: z.string().regex(HHMM_REGEX, "Use HH:mm format (e.g., 13:00)"),
  })
  .refine(
    (w) => {
      const [sh, sm] = w.startTime.split(":").map(Number);
      const [eh, em] = w.endTime.split(":").map(Number);
      return eh * 60 + em > sh * 60 + sm;
    },
    {
      message: "End time must be later than start time",
      path: ["endTime"],
    }
  );

export const volunteerProfileFormSchema = z.object({
  skills: z.array(z.string().trim().min(1).max(60)).max(30),
  interests: z.array(z.string().trim().min(1).max(60)).max(30),
  availability: z.array(availabilityWindowSchema).max(21),
  preferredLocation: z.object({
    city: z.string().trim().min(2, "City must be at least 2 characters").max(80),
    state: z.string().trim().min(2, "State must be at least 2 characters").max(80),
    country: z.string().trim().min(2, "Country must be at least 2 characters").max(80),
    remoteAvailable: z.boolean(),
  }),
  experienceYears: z
    .number()
    .int("Experience must be a whole number of years")
    .min(0, "Cannot be negative")
    .max(60, "Maximum 60 years"),
  experienceSummary: z
    .string()
    .trim()
    .max(1000, "Summary must not exceed 1,000 characters")
    .optional(),
  isPublicDirectoryVisible: z.boolean(),
});

export function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Deterministic, explainable rule-based matching score (0–100) between a
 * volunteer profile and an open opportunity. Explicitly NOT a trained ML model.
 */
export function computeRuleBasedMatch(
  profile: VolunteerProfileDto | null,
  opportunity: VolunteerOpportunityDto
): VolunteerMatchResult | null {
  if (!profile) return null;

  const userSkills = new Set(profile.skills.map(normalizeTag));
  const reqSkills = opportunity.requiredSkills.map(normalizeTag).filter(Boolean);

  const matchedSkills = reqSkills.filter((s) => userSkills.has(s));
  const missingSkills = reqSkills.filter((s) => !userSkills.has(s));

  // Skills contribute up to 65 points
  const skillScore =
    reqSkills.length === 0
      ? 65
      : Math.round((matchedSkills.length / reqSkills.length) * 65);

  // Location / remote contributes up to 35 points
  const sameCity =
    Boolean(profile.preferredLocation.city) &&
    profile.preferredLocation.city.trim().toLowerCase() ===
      opportunity.location.city.trim().toLowerCase();
  const sameState =
    Boolean(profile.preferredLocation.state) &&
    profile.preferredLocation.state.trim().toLowerCase() ===
      opportunity.location.state.trim().toLowerCase();
  const remoteMatch =
    opportunity.location.isRemote && profile.preferredLocation.remoteAvailable;

  let locationScore = 0;
  let locationMatched = false;
  const reasons: string[] = [];

  if (reqSkills.length === 0) {
    reasons.push("No specialized skills required — open to all volunteers.");
  } else if (matchedSkills.length > 0) {
    reasons.push(
      `Matches ${matchedSkills.length} of ${reqSkills.length} required skill${reqSkills.length === 1 ? "" : "s"}.`
    );
  } else {
    reasons.push("No overlapping skills found yet — update your profile to improve matching.");
  }

  if (remoteMatch) {
    locationScore = 35;
    locationMatched = true;
    reasons.push("Remote opportunity matches your remote availability.");
  } else if (sameCity) {
    locationScore = 35;
    locationMatched = true;
    reasons.push(`Located in your preferred city (${opportunity.location.city}).`);
  } else if (sameState) {
    locationScore = 18;
    locationMatched = false;
    reasons.push(`Located in your preferred state (${opportunity.location.state}).`);
  } else if (opportunity.location.isRemote) {
    locationScore = 20;
    locationMatched = true;
    reasons.push("Can be joined remotely.");
  } else {
    reasons.push(`Opportunity is in ${opportunity.location.city}, ${opportunity.location.state}.`);
  }

  return {
    score: Math.min(100, skillScore + locationScore),
    matchedSkills,
    missingSkills,
    locationMatched,
    reasons,
  };
}

export function getRemainingSeats(maxCapacity: number, confirmedCount: number): number {
  return Math.max(0, maxCapacity - confirmedCount);
}

export function formatShiftTimeRange(startIso: string, endIso: string): {
  dateLabel: string;
  timeLabel: string;
  durationHours: number;
} {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { dateLabel: "—", timeLabel: "—", durationHours: 0 };
  }

  const dateLabel = start.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const timeFmt = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  const timeLabel = `${timeFmt.format(start)} – ${timeFmt.format(end)}`;
  const durationHours = Math.max(
    0,
    Math.round(((end.getTime() - start.getTime()) / 3_600_000) * 10) / 10
  );

  return { dateLabel, timeLabel, durationHours };
}

export function formatDateTimeShort(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
