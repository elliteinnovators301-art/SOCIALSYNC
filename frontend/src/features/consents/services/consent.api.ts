import {
  apiRequest,
  ApiClientError,
  type ApiSuccessEnvelope,
} from "@/lib/api/api-client";
import {
  CONSENT_STATUSES,
  CONSENT_TYPES,
  type ConsentListData,
  type ConsentRecordDto,
  type ConsentStatus,
  type ConsentType,
  type CreateBeneficiaryConsentPayload,
  type CreateSelfConsentPayload,
  type ListCampaignConsentsParams,
  type ListMyConsentsParams,
} from "../types/consent.types";

const CONSENT_TYPE_SET = new Set<string>(CONSENT_TYPES);
const CONSENT_STATUS_SET = new Set<string>(CONSENT_STATUSES);
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

export function isValidObjectId(value: string | undefined): value is string {
  return typeof value === "string" && OBJECT_ID_REGEX.test(value.trim());
}

export function isValidConsentType(value: unknown): value is ConsentType {
  return typeof value === "string" && CONSENT_TYPE_SET.has(value);
}

export function isValidConsentStatus(value: unknown): value is ConsentStatus {
  return typeof value === "string" && CONSENT_STATUS_SET.has(value);
}

function asIdString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && "toString" in value) {
    const str = String(value);
    if (str && str !== "[object Object]") return str;
  }
  return null;
}

/**
 * Normalizes backend consent payloads into `ConsentRecordDto` while validating
 * required fields and enum membership at runtime.
 * Supports both safe DTOs (`id`) and legacy raw lean payloads (`_id`) returned
 * by pre-existing self/beneficiary consent endpoints.
 */
export function normalizeConsentRecord(value: unknown): ConsentRecordDto {
  if (!value || typeof value !== "object") {
    throw new ApiClientError({
      message: "Invalid consent record response",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  const obj = value as Record<string, unknown>;
  const id = asIdString(obj.id ?? obj._id);
  const userId = asIdString(obj.userId);
  if (!id || !userId) {
    throw new ApiClientError({
      message: "Consent record is missing required identifiers",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  if (!isValidConsentType(obj.consentType)) {
    throw new ApiClientError({
      message: "Consent record has an unsupported consent type",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  if (!isValidConsentStatus(obj.status)) {
    throw new ApiClientError({
      message: "Consent record has an unsupported status",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  if (typeof obj.policyVersion !== "string" || !obj.policyVersion.trim()) {
    throw new ApiClientError({
      message: "Consent record is missing policy version",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  if (typeof obj.consentedAt !== "string") {
    throw new ApiClientError({
      message: "Consent record is missing consentedAt timestamp",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }

  const campaignId =
    obj.campaignId !== undefined ? asIdString(obj.campaignId) ?? undefined : undefined;

  return {
    id,
    userId,
    consentType: obj.consentType,
    status: obj.status,
    policyVersion: obj.policyVersion,
    consentedAt: obj.consentedAt,
    ...(typeof obj.withdrawnAt === "string"
      ? { withdrawnAt: obj.withdrawnAt }
      : {}),
    ...(campaignId ? { campaignId } : {}),
    ...(typeof obj.notes === "string" ? { notes: obj.notes } : {}),
    ...(typeof obj.createdAt === "string" ? { createdAt: obj.createdAt } : {}),
  };
}

function assertValidConsentList(data: unknown): ConsentListData {
  if (!data || typeof data !== "object") {
    throw new ApiClientError({
      message: "Invalid consent list response",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.items)) {
    throw new ApiClientError({
      message: "Invalid consent list items",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  const p = obj.pagination as Record<string, unknown> | undefined;
  if (
    !p ||
    typeof p.page !== "number" ||
    typeof p.limit !== "number" ||
    typeof p.total !== "number" ||
    typeof p.totalPages !== "number" ||
    typeof p.hasNextPage !== "boolean" ||
    typeof p.hasPrevPage !== "boolean"
  ) {
    throw new ApiClientError({
      message: "Invalid consent pagination metadata",
      statusCode: 502,
      code: "INVALID_RESPONSE",
    });
  }
  return {
    items: obj.items.map(normalizeConsentRecord),
    pagination: {
      page: p.page,
      limit: p.limit,
      total: p.total,
      totalPages: p.totalPages,
      hasNextPage: p.hasNextPage,
      hasPrevPage: p.hasPrevPage,
    },
  };
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      qs.set(k, String(v));
    }
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

export const consentApi = {
  async listMyConsents(
    params: ListMyConsentsParams = {},
    signal?: AbortSignal
  ): Promise<ApiSuccessEnvelope<ConsentListData>> {
    const res = await apiRequest<unknown>(
      `/consents/me${buildQuery({ page: params.page, limit: params.limit })}`,
      { method: "GET", withAuth: true, signal }
    );
    return { ...res, data: assertValidConsentList(res.data) };
  },

  async recordMyConsent(
    payload: CreateSelfConsentPayload
  ): Promise<ApiSuccessEnvelope<{ consent: ConsentRecordDto }>> {
    if (payload.campaignId && !isValidObjectId(payload.campaignId)) {
      throw new ApiClientError({
        message: "Invalid campaign identifier",
        statusCode: 400,
        code: "INVALID_ID",
      });
    }
    const res = await apiRequest<{ consent: unknown }>("/consents", {
      method: "POST",
      withAuth: true,
      retryOnUnauthorized: false,
      body: {
        consentType: payload.consentType,
        status: payload.status,
        policyVersion: payload.policyVersion ?? "1.0",
        ...(payload.campaignId ? { campaignId: payload.campaignId } : {}),
        ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      },
    });
    return {
      ...res,
      data: { consent: normalizeConsentRecord(res.data?.consent) },
    };
  },

  async listCampaignConsents(
    campaignId: string,
    params: ListCampaignConsentsParams = {},
    signal?: AbortSignal
  ): Promise<ApiSuccessEnvelope<ConsentListData>> {
    if (!isValidObjectId(campaignId)) {
      throw new ApiClientError({
        message: "Invalid campaign identifier",
        statusCode: 400,
        code: "INVALID_ID",
      });
    }
    const query = buildQuery({
      page: params.page,
      limit: params.limit,
      consentType:
        params.consentType && isValidConsentType(params.consentType)
          ? params.consentType
          : undefined,
      status:
        params.status && isValidConsentStatus(params.status)
          ? params.status
          : undefined,
    });
    const res = await apiRequest<unknown>(
      `/consents/campaign/${encodeURIComponent(campaignId)}${query}`,
      { method: "GET", withAuth: true, signal }
    );
    return { ...res, data: assertValidConsentList(res.data) };
  },

  async recordBeneficiaryConsent(
    ngoId: string,
    payload: CreateBeneficiaryConsentPayload
  ): Promise<ApiSuccessEnvelope<{ consent: ConsentRecordDto }>> {
    if (!isValidObjectId(ngoId) || !isValidObjectId(payload.subjectUserId)) {
      throw new ApiClientError({
        message: "Invalid NGO or beneficiary identifier",
        statusCode: 400,
        code: "INVALID_ID",
      });
    }
    if (payload.campaignId && !isValidObjectId(payload.campaignId)) {
      throw new ApiClientError({
        message: "Invalid campaign identifier",
        statusCode: 400,
        code: "INVALID_ID",
      });
    }
    const res = await apiRequest<{ consent: unknown }>(
      `/ngos/${encodeURIComponent(ngoId)}/consents/beneficiary`,
      {
        method: "POST",
        withAuth: true,
        retryOnUnauthorized: false,
        body: {
          subjectUserId: payload.subjectUserId.trim(),
          consentType: payload.consentType,
          status: payload.status,
          policyVersion: payload.policyVersion ?? "1.0",
          ...(payload.campaignId ? { campaignId: payload.campaignId } : {}),
          ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
        },
      }
    );
    return {
      ...res,
      data: { consent: normalizeConsentRecord(res.data?.consent) },
    };
  },
};
