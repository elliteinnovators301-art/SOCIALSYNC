export const CONSENT_TYPES = [
  "DATA_PROCESSING_TERMS",
  "PUBLIC_DONOR_DISPLAY",
  "PUBLIC_VOLUNTEER_PROFILE",
  "BENEFICIARY_STORY_PUBLICATION",
  "BENEFICIARY_MEDIA_PUBLICATION",
  "COMMUNICATIONS",
] as const;

export type ConsentType = (typeof CONSENT_TYPES)[number];

export const CONSENT_STATUSES = ["GRANTED", "WITHDRAWN"] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export const BENEFICIARY_CONSENT_TYPES: readonly ConsentType[] = [
  "BENEFICIARY_STORY_PUBLICATION",
  "BENEFICIARY_MEDIA_PUBLICATION",
  "PUBLIC_DONOR_DISPLAY",
];

export interface ConsentRecordDto {
  id: string;
  userId: string;
  consentType: ConsentType;
  status: ConsentStatus;
  policyVersion: string;
  consentedAt: string;
  withdrawnAt?: string;
  campaignId?: string;
  notes?: string;
  createdAt?: string;
}

export interface ConsentPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface ConsentListData {
  items: ConsentRecordDto[];
  pagination: ConsentPagination;
}

export interface ListMyConsentsParams {
  page?: number;
  limit?: number;
}

export interface ListCampaignConsentsParams {
  page?: number;
  limit?: number;
  consentType?: ConsentType;
  status?: ConsentStatus;
}

export interface CreateSelfConsentPayload {
  consentType: ConsentType;
  status: ConsentStatus;
  policyVersion?: string;
  campaignId?: string;
  notes?: string;
}

export interface CreateBeneficiaryConsentPayload
  extends CreateSelfConsentPayload {
  subjectUserId: string;
}
