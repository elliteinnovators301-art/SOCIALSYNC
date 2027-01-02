import { Types, type ClientSession } from "mongoose";
import type { ConsentType } from "../constants/enums";
import { ERROR_CODES } from "../constants/httpStatus";
import { ConsentRecord } from "../models/ConsentRecord";
import { ApiError } from "../utils/ApiError";
import { isValidObjectIdString } from "../utils/tenantQuery";

export const DATA_PROCESSING_TERMS_POLICY_VERSION = "1.0";

export const PUBLICATION_CONSENT_TYPES: readonly ConsentType[] = [
  "BENEFICIARY_STORY_PUBLICATION",
  "BENEFICIARY_MEDIA_PUBLICATION",
  "PUBLIC_DONOR_DISPLAY",
];

/**
 * Verifies that every referenced `ConsentRecord` ID:
 * 1. Is a valid ObjectId and exists in `consentRecords`.
 * 2. Has `status === "GRANTED"` on the referenced record.
 * 3. Has an allowed publication/display `consentType` (prevents misusing
 *    platform terms or communications consents as beneficiary publication consent).
 * 4. Is explicitly associated with the target `campaignId`.
 * 5. Has NOT been superseded by a newer `WITHDRAWN` append-only record for the
 *    same `(userId, consentType, campaignId)` tuple.
 *
 * Returns deduplicated `Types.ObjectId[]`. Throws `400 CONSENT_REQUIRED` (or
 * `400 INVALID_ID` on malformed IDs) if any reference fails validation.
 */
export async function verifyActiveConsentRecordIds(input: {
  consentRecordIds: readonly string[];
  campaignId: Types.ObjectId;
  allowedTypes?: readonly ConsentType[];
  session?: ClientSession;
}): Promise<Types.ObjectId[]> {
  if (input.consentRecordIds.length === 0) {
    return [];
  }

  const allowedTypes = new Set<ConsentType>(
    input.allowedTypes ?? PUBLICATION_CONSENT_TYPES
  );

  const uniqueHexIds = Array.from(new Set(input.consentRecordIds));
  const uniqueObjIds = uniqueHexIds.map((raw) => {
    if (!isValidObjectIdString(raw)) {
      throw ApiError.badRequest(
        "Invalid consentRecordId",
        ERROR_CODES.INVALID_ID
      );
    }
    return new Types.ObjectId(raw);
  });

  const query = ConsentRecord.find({ _id: { $in: uniqueObjIds } });
  if (input.session) {
    query.session(input.session);
  }
  const records = await query.lean();

  if (records.length !== uniqueObjIds.length) {
    throw ApiError.badRequest(
      "One or more referenced consent records do not exist",
      ERROR_CODES.CONSENT_REQUIRED
    );
  }

  const seenTuples = new Map<
    string,
    { userId: Types.ObjectId; consentType: ConsentType; campaignId: Types.ObjectId }
  >();

  for (const record of records) {
    if (record.status !== "GRANTED") {
      throw ApiError.badRequest(
        "One or more referenced consent records are withdrawn",
        ERROR_CODES.CONSENT_REQUIRED
      );
    }

    if (!allowedTypes.has(record.consentType)) {
      throw ApiError.badRequest(
        "Consent record type is not valid for campaign publication",
        ERROR_CODES.CONSENT_REQUIRED
      );
    }

    if (!record.campaignId || !record.campaignId.equals(input.campaignId)) {
      throw ApiError.badRequest(
        "Consent record is not associated with this campaign",
        ERROR_CODES.CONSENT_REQUIRED
      );
    }

    const tupleKey = `${record.userId.toString()}:${record.consentType}:${record.campaignId.toString()}`;
    if (!seenTuples.has(tupleKey)) {
      seenTuples.set(tupleKey, {
        userId: record.userId,
        consentType: record.consentType,
        campaignId: record.campaignId,
      });
    }
  }

  // Because ConsentRecord is append-only, verify that the latest record for
  // each (userId, consentType, campaignId) tuple is still GRANTED.
  for (const tuple of seenTuples.values()) {
    const latestQuery = ConsentRecord.findOne({
      userId: tuple.userId,
      consentType: tuple.consentType,
      campaignId: tuple.campaignId,
    })
      .sort({ consentedAt: -1, createdAt: -1, _id: -1 })
      .select("status");
    if (input.session) {
      latestQuery.session(input.session);
    }
    const latest = await latestQuery.lean();
    if (!latest || latest.status !== "GRANTED") {
      throw ApiError.badRequest(
        "Referenced consent has been withdrawn and cannot be used",
        ERROR_CODES.CONSENT_REQUIRED
      );
    }
  }

  return uniqueObjIds;
}
