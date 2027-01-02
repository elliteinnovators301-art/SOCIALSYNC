import { ApiClientError } from "@/lib/api/api-client";
import type {
  ConsentRecordDto,
  ConsentStatus,
  ConsentType,
} from "../types/consent.types";

export interface ConsentTypeMeta {
  label: string;
  description: string;
}

export const CONSENT_TYPE_META: Readonly<Record<ConsentType, ConsentTypeMeta>> = {
  DATA_PROCESSING_TERMS: {
    label: "Data Processing Terms",
    description:
      "Core platform agreement allowing SOCIALSYNC to process account data.",
  },
  PUBLIC_DONOR_DISPLAY: {
    label: "Public Donor Display",
    description:
      "Permission to display your name on supported campaign transparency views.",
  },
  PUBLIC_VOLUNTEER_PROFILE: {
    label: "Public Volunteer Profile",
    description:
      "Permission for verified NGOs to discover your volunteer profile.",
  },
  BENEFICIARY_STORY_PUBLICATION: {
    label: "Beneficiary Story Publication",
    description:
      "Authorization to publish a beneficiary's story in campaign updates or impact reports.",
  },
  BENEFICIARY_MEDIA_PUBLICATION: {
    label: "Beneficiary Media Publication",
    description:
      "Authorization to publish approved photos or videos in campaign updates or impact reports.",
  },
  COMMUNICATIONS: {
    label: "Platform Communications",
    description:
      "Permission to receive non-essential platform announcements and updates.",
  },
};

export function getConsentStatusBadgeClass(status: ConsentStatus): string {
  return status === "GRANTED"
    ? "border-forest-200 bg-forest-50 text-forest-800"
    : "border-red-200 bg-red-50 text-red-800";
}

/**
 * Derives the latest append-only status per `(consentType, campaignId)` tuple.
 * Never mutates historical records.
 */
export function computeEffectiveConsents(
  records: readonly ConsentRecordDto[]
): Map<string, ConsentRecordDto> {
  const sorted = [...records].sort((a, b) => {
    const ta = new Date(a.consentedAt).getTime();
    const tb = new Date(b.consentedAt).getTime();
    if (tb !== ta) return tb - ta;
    const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (cb !== ca) return cb - ca;
    return b.id.localeCompare(a.id);
  });

  const effective = new Map<string, ConsentRecordDto>();
  for (const record of sorted) {
    const key = `${record.consentType}:${record.campaignId ?? ""}`;
    if (!effective.has(key)) {
      effective.set(key, record);
    }
  }
  return effective;
}

export function mapConsentErrorMessage(
  error: unknown,
  fallback = "Unable to complete the consent request. Please try again."
): string {
  if (error instanceof ApiClientError) {
    if (error.isNetworkError) {
      return "Unable to reach the server. Please check your connection and try again.";
    }
    if (error.statusCode === 401) {
      return "Your session has expired. Please sign in again.";
    }
    if (error.statusCode === 403) {
      return "You do not have permission to view or manage these consent records.";
    }
    if (error.statusCode === 404) {
      return "The requested campaign or consent record could not be found.";
    }
    if (error.statusCode === 400 && error.code === "INVALID_ID") {
      return "Please provide a valid identifier.";
    }
    if (error.statusCode === 400 && error.code === "CONSENT_REQUIRED") {
      return "Active granted consent is required for this action.";
    }
    if (error.statusCode === 429) {
      return "Too many requests. Please wait a moment and try again.";
    }
    return fallback;
  }
  return fallback;
}
