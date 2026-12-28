import { Types, type ClientSession } from "mongoose";
import { ERROR_CODES, HTTP_STATUS } from "../../constants/httpStatus";
import { NGOProfile } from "../../models/NGOProfile";
import { ApiError } from "../../utils/ApiError";

/**
 * Acquires a document-level write lock on the parent `NGOProfile` inside a
 * MongoDB snapshot transaction so concurrent ownership transfers, demotions,
 * removals, invitations, revocations, archives, and acceptances serialize and
 * cannot suffer snapshot write-skew.
 */
export async function lockNgoAnchor(
  ngoId: Types.ObjectId,
  session: ClientSession
): Promise<void> {
  const res = await NGOProfile.updateOne(
    { _id: ngoId, isDeleted: false },
    { $currentDate: { updatedAt: true } },
    { session }
  );
  if (res.matchedCount === 0) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "Access to NGO tenant is denied",
      ERROR_CODES.TENANT_ACCESS_DENIED
    );
  }
}
