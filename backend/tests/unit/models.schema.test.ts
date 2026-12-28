import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { ALL_COLLECTION_NAMES } from "../../src/constants/enums";
import {
  ALL_MODELS,
  Campaign,
  CampaignExpense,
  ConsentRecord,
  Contribution,
  Donation,
  NGOInvitation,
  NGOMembership,
  NGOProfile,
  NGORequirement,
  RequirementFulfillment,
  ResourceRequest,
  ResourceTransfer,
  User,
  VolunteerRegistration,
  VolunteerShift,
} from "../../src/models";

const oid = () => new Types.ObjectId();

async function getValidationError(doc: {
  validate: () => Promise<void>;
}): Promise<Record<string, unknown> | undefined> {
  try {
    await doc.validate();
    return undefined;
  } catch (err) {
    return (err as { errors?: Record<string, unknown> }).errors;
  }
}

describe("All 23 Mongoose models (non-database schema & index verification)", () => {
  it("registers exactly the 23 approved camelCase collection names", () => {
    expect(ALL_MODELS).toHaveLength(23);
    const modelCollections = ALL_MODELS.map((m) => m.collection.collectionName);
    expect(modelCollections).toEqual(ALL_COLLECTION_NAMES);
  });

  it("enforces Subphase 4.4B NGOMembership, NGOInvitation, and relaxed NGOProfile adminUserId index", async () => {
    // D-03: NGOProfile.adminUserId index is non-unique for multi-NGO ownership.
    const adminIdx = NGOProfile.schema
      .indexes()
      .find(([, opts]) => opts.name === "idx_ngoProfiles_adminUserId");
    expect(adminIdx).toBeDefined();
    expect(adminIdx?.[1].unique).toBeUndefined();

    // NGOMembership unique (userId, ngoProfileId) + conditional revoked fields.
    const memIdx = NGOMembership.schema
      .indexes()
      .find(([, opts]) => opts.name === "uniq_ngoMemberships_user_ngo");
    expect(memIdx?.[1].unique).toBe(true);

    const revokedMem = new NGOMembership({
      userId: oid(),
      ngoProfileId: oid(),
      role: "COORDINATOR",
      status: "REVOKED",
    });
    const memErrors = await getValidationError(revokedMem);
    expect(memErrors?.revokedByUserId).toBeDefined();
    expect(memErrors?.revokedAt).toBeDefined();

    // NGOInvitation stores tokenHash with select: false, forbids NGO_OWNER,
    // and enforces unique pending (ngoProfileId, email) partial index.
    expect(NGOInvitation.schema.path("tokenHash").options.select).toBe(false);
    const invOwner = new NGOInvitation({
      ngoProfileId: oid(),
      invitedByUserId: oid(),
      email: "owner@example.org",
      role: "NGO_OWNER" as unknown as "NGO_ADMIN",
      tokenHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    expect((await getValidationError(invOwner))?.role).toBeDefined();

    const invPendingIdx = NGOInvitation.schema
      .indexes()
      .find(([, opts]) => opts.name === "uniq_ngoInvitations_pending_ngo_email");
    expect(invPendingIdx?.[1].unique).toBe(true);
    expect(invPendingIdx?.[1].partialFilterExpression).toEqual({
      status: "PENDING",
    });
  });

  it("protects sensitive fields via select: false", () => {
    expect(User.schema.path("passwordHash").options.select).toBe(false);
    expect(User.schema.path("refreshSessions").options.select).toBe(false);
    expect(User.schema.path("passwordResetTokenHash").options.select).toBe(
      false
    );
    expect(NGOProfile.schema.path("verificationDocuments").options.select).toBe(
      false
    );
    expect(CampaignExpense.schema.path("receiptUrl").options.select).toBe(false);
  });

  it("uses successfulDonationCount (not donorCount) on campaigns and enforces endDate > startDate", async () => {
    expect(Campaign.schema.path("successfulDonationCount")).toBeDefined();
    expect(Campaign.schema.path("donorCount")).toBeUndefined();

    const invalid = new Campaign({
      ngoProfileId: oid(),
      createdByUserId: oid(),
      title: "Valid Campaign Title",
      slug: "valid-campaign-title",
      summary: "Summary text",
      description: "Full description text",
      category: "SHELTER",
      goalAmountMinor: 100000,
      currency: "INR",
      location: { city: "Kochi", state: "Kerala", country: "India" },
      startDate: new Date("2027-01-10"),
      endDate: new Date("2027-01-05"),
    });
    expect((await getValidationError(invalid))?.endDate).toBeDefined();
  });

  it("enforces donations.isSandbox === true strictly", async () => {
    const doc = new Donation({
      donorUserId: oid(),
      campaignId: oid(),
      ngoProfileId: oid(),
      amountMinor: 50000,
      currency: "INR",
      isSandbox: false,
      sandboxTransactionRef: "SS-SBX-TEST-1",
      idempotencyKey: "idem-key-123456",
    });
    expect((await getValidationError(doc))?.isSandbox).toBeDefined();
  });

  it("defines volunteerRegistrations partial unique index with $in on active statuses", () => {
    const indexes = VolunteerRegistration.schema.indexes();
    const match = indexes.find(
      ([, opts]) =>
        opts.name === "uniq_volunteerRegistrations_active_shift_volunteer"
    );
    expect(match).toBeDefined();
    expect(match?.[1].unique).toBe(true);
    expect(match?.[1].partialFilterExpression).toEqual({
      status: { $in: ["PENDING", "APPROVED"] },
    });
  });

  it("rejects volunteer shift confirmedCount > maxCapacity and endTime <= startTime", async () => {
    const shift = new VolunteerShift({
      opportunityId: oid(),
      ngoProfileId: oid(),
      title: "Morning Shift",
      startTime: new Date("2027-01-10T10:00:00Z"),
      endTime: new Date("2027-01-10T09:00:00Z"),
      location: "Town Hall",
      maxCapacity: 5,
      confirmedCount: 6,
    });
    const errors = await getValidationError(shift);
    expect(errors?.endTime).toBeDefined();
    expect(errors?.confirmedCount).toBeDefined();
  });

  it("enforces onHandQuantity + fulfilledQuantity <= requiredQuantity on ngoRequirements", async () => {
    const reqDoc = new NGORequirement({
      ngoProfileId: oid(),
      category: "BLANKETS",
      resourceName: "Thermal Blankets",
      unit: "blankets",
      requiredQuantity: 100,
      onHandQuantity: 40,
      fulfilledQuantity: 65,
      location: { city: "Kochi", state: "Kerala", country: "India" },
      requiredByDate: new Date("2027-02-01"),
    });
    expect((await getValidationError(reqDoc))?.fulfilledQuantity).toBeDefined();
  });

  it("requires donationId for MONETARY_SANDBOX contributions and omits duplicate money fields", async () => {
    expect(Contribution.schema.path("amountMinor")).toBeUndefined();
    expect(Contribution.schema.path("currency")).toBeUndefined();

    const doc = new Contribution({
      requirementId: oid(),
      ngoProfileId: oid(),
      contributorUserId: oid(),
      contributionType: "MONETARY_SANDBOX",
      quantity: 5,
      unit: "kits",
    });
    expect((await getValidationError(doc))?.donationId).toBeDefined();

    const idx = Contribution.schema
      .indexes()
      .find(([, opts]) => opts.name === "uniq_contributions_donationId");
    expect(idx?.[1].unique).toBe(true);
    expect(idx?.[1].partialFilterExpression).toEqual({
      donationId: { $type: "objectId" },
    });
  });

  it("rejects self-requests and self-transfers across NGOs", async () => {
    const sameNgo = oid();
    const reqDoc = new ResourceRequest({
      requestingNgoProfileId: sameNgo,
      ownerNgoProfileId: sameNgo,
      resourceListingId: oid(),
      requestedQuantity: 10,
    });
    expect(
      (await getValidationError(reqDoc))?.requestingNgoProfileId
    ).toBeDefined();

    const transfer = new ResourceTransfer({
      resourceRequestId: oid(),
      sourceNgoProfileId: sameNgo,
      receivingNgoProfileId: sameNgo,
      resourceListingId: oid(),
      quantityTransferred: 10,
      unit: "blankets",
    });
    expect(
      (await getValidationError(transfer))?.receivingNgoProfileId
    ).toBeDefined();
  });

  it("prevents dual source refs on requirementFulfillments and defines dual unique partial indexes", async () => {
    const doc = new RequirementFulfillment({
      requirementId: oid(),
      ngoProfileId: oid(),
      contributionId: oid(),
      resourceTransferId: oid(),
      fulfilledQuantity: 10,
      unit: "kits",
      recordedBy: oid(),
    });
    expect((await getValidationError(doc))?.contributionId).toBeDefined();

    const names = RequirementFulfillment.schema
      .indexes()
      .map(([, opts]) => opts.name);
    expect(names).toContain("uniq_requirementFulfillments_contributionId");
    expect(names).toContain("uniq_requirementFulfillments_resourceTransferId");
  });

  it("enforces conditional required fields on campaignExpenses and consentRecords", async () => {
    const exp = new CampaignExpense({
      campaignId: oid(),
      ngoProfileId: oid(),
      category: "SUPPLIES",
      amountMinor: 1000,
      currency: "INR",
      description: "Blankets",
      expenseDate: new Date(),
      submittedBy: oid(),
      status: "VOIDED",
    });
    expect((await getValidationError(exp))?.voidReason).toBeDefined();

    const consent = new ConsentRecord({
      userId: oid(),
      consentType: "PUBLIC_DONOR_DISPLAY",
      status: "WITHDRAWN",
      policyVersion: "1.0",
    });
    expect((await getValidationError(consent))?.withdrawnAt).toBeDefined();
  });
});
