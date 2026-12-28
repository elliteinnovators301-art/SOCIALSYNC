import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import {
  AuditLog,
  Campaign,
  CampaignExpense,
  CampaignUpdate,
  ConsentRecord,
  Donation,
  ImpactReport,
  NGOProfile,
  NGORequirement,
  RequirementFulfillment,
  ResourceListing,
  User,
  VolunteerProfile,
} from "../../src/models";
import { isSafeUrlOrUploadPath } from "../../src/utils/urlValidator";

const oid = () => new Types.ObjectId();

async function getValidationErrors(doc: {
  validate: () => Promise<void>;
}): Promise<Record<string, unknown> | undefined> {
  try {
    await doc.validate();
    return undefined;
  } catch (err) {
    return (err as { errors?: Record<string, unknown> }).errors;
  }
}

describe("H-02: Quantity derived consistency validation", () => {
  it("accepts consistent ngoRequirements.shortageQuantity and rejects mismatch", async () => {
    const valid = new NGORequirement({
      ngoProfileId: oid(),
      category: "FOOD_KITS",
      resourceName: "Dry Food Kits",
      unit: "kits",
      requiredQuantity: 100,
      onHandQuantity: 25,
      fulfilledQuantity: 35,
      shortageQuantity: 40,
      location: { city: "Kochi", state: "Kerala", country: "India" },
      requiredByDate: new Date("2027-02-01"),
    });
    expect(await getValidationErrors(valid)).toBeUndefined();

    const invalid = new NGORequirement({
      ngoProfileId: oid(),
      category: "FOOD_KITS",
      resourceName: "Dry Food Kits",
      unit: "kits",
      requiredQuantity: 100,
      onHandQuantity: 25,
      fulfilledQuantity: 35,
      shortageQuantity: 10, // should be 40
      location: { city: "Kochi", state: "Kerala", country: "India" },
      requiredByDate: new Date("2027-02-01"),
    });
    expect((await getValidationErrors(invalid))?.shortageQuantity).toBeDefined();
  });

  it("accepts consistent resourceListings.availableQuantity and rejects mismatch", async () => {
    const valid = new ResourceListing({
      ngoProfileId: oid(),
      category: "BLANKETS",
      resourceName: "Wool Blankets",
      totalQuantity: 80,
      allocatedQuantity: 30,
      availableQuantity: 50,
      unit: "blankets",
      location: { city: "Thrissur", state: "Kerala", country: "India" },
    });
    expect(await getValidationErrors(valid)).toBeUndefined();

    const invalid = new ResourceListing({
      ngoProfileId: oid(),
      category: "BLANKETS",
      resourceName: "Wool Blankets",
      totalQuantity: 80,
      allocatedQuantity: 30,
      availableQuantity: 75, // should be 50
      unit: "blankets",
      location: { city: "Thrissur", state: "Kerala", country: "India" },
    });
    expect(
      (await getValidationErrors(invalid))?.availableQuantity
    ).toBeDefined();
  });
});

describe("H-03: URL and upload path allow-list validation", () => {
  it("accepts legitimate https://, http://, and safe /uploads/ paths", () => {
    expect(isSafeUrlOrUploadPath("https://socialsync.example.org/img.png")).toBe(
      true
    );
    expect(isSafeUrlOrUploadPath("http://localhost:5000/assets/logo.jpg")).toBe(
      true
    );
    expect(isSafeUrlOrUploadPath("/uploads/campaigns/drive_01.webp")).toBe(true);
  });

  it("rejects dangerous schemes, traversal, backslashes, and unexpected paths", () => {
    expect(isSafeUrlOrUploadPath("javascript:alert(1)")).toBe(false);
    expect(isSafeUrlOrUploadPath("data:text/html,<script>x</script>")).toBe(
      false
    );
    expect(isSafeUrlOrUploadPath("file:///etc/passwd")).toBe(false);
    expect(isSafeUrlOrUploadPath("//evil.example/a.png")).toBe(false);
    expect(isSafeUrlOrUploadPath("/uploads/../secret.env")).toBe(false);
    expect(isSafeUrlOrUploadPath("/uploads/sub\\file.png")).toBe(false);
    expect(isSafeUrlOrUploadPath("relative/path.png")).toBe(false);
    expect(isSafeUrlOrUploadPath("/private/receipts/rcpt.pdf")).toBe(false);
  });

  it("enforces URL/path validation across affected Mongoose models", async () => {
    const user = new User({
      fullName: "Test User",
      email: "urltest@example.org",
      passwordHash: "hashed",
      role: "DONOR",
      avatarUrl: "javascript:alert(1)",
    });
    expect((await getValidationErrors(user))?.avatarUrl).toBeDefined();

    const ngo = new NGOProfile({
      adminUserId: oid(),
      organizationName: "Test NGO",
      registrationNumber: "REG-URL-1",
      description: "Desc",
      address: { line1: "1 St", city: "Kochi", state: "KL", country: "IN" },
      contactEmail: "ngo@example.org",
      websiteUrl: "javascript:void(0)",
      logoUrl: "/uploads/ngo/logo.png",
      verificationDocuments: [
        { docType: "CERT", fileUrl: "/uploads/../escape.pdf" },
      ],
    });
    const ngoErrs = await getValidationErrors(ngo);
    expect(ngoErrs?.websiteUrl).toBeDefined();
    expect(ngoErrs?.logoUrl).toBeUndefined();
    expect(ngoErrs?.["verificationDocuments.0.fileUrl"]).toBeDefined();

    const camp = new Campaign({
      ngoProfileId: oid(),
      createdByUserId: oid(),
      title: "Valid Drive Title",
      slug: "valid-drive-title",
      summary: "Summary",
      description: "Description",
      category: "SHELTER",
      goalAmountMinor: 10000,
      location: { city: "Kochi", state: "KL", country: "IN" },
      startDate: new Date("2027-01-01"),
      endDate: new Date("2027-02-01"),
      images: [{ url: "data:image/svg+xml,<svg/>", isCover: true }],
    });
    expect((await getValidationErrors(camp))?.["images.0.url"]).toBeDefined();

    const update = new CampaignUpdate({
      campaignId: oid(),
      ngoProfileId: oid(),
      authorUserId: oid(),
      title: "Update 1",
      description: "Desc",
      mediaUrls: ["javascript:alert(1)"],
    });
    expect((await getValidationErrors(update))?.mediaUrls).toBeDefined();

    const exp = new CampaignExpense({
      campaignId: oid(),
      ngoProfileId: oid(),
      category: "SUPPLIES",
      amountMinor: 500,
      currency: "INR",
      description: "Items",
      expenseDate: new Date(),
      submittedBy: oid(),
      receiptUrl: "file:///tmp/r.pdf",
    });
    expect((await getValidationErrors(exp))?.receiptUrl).toBeDefined();

    const rep = new ImpactReport({
      campaignId: oid(),
      ngoProfileId: oid(),
      title: "Impact Summary",
      outcomesAchieved: "Outcomes",
      reportingPeriodStart: new Date("2027-01-01"),
      reportingPeriodEnd: new Date("2027-01-31"),
      createdBy: oid(),
      supportingEvidenceUrls: ["/uploads/../private.pdf"],
    });
    expect(
      (await getValidationErrors(rep))?.supportingEvidenceUrls
    ).toBeDefined();

    const ful = new RequirementFulfillment({
      requirementId: oid(),
      ngoProfileId: oid(),
      fulfilledQuantity: 10,
      unit: "kits",
      recordedBy: oid(),
      evidenceUrls: ["https://example.org/ok.jpg", "javascript:bad()"],
    });
    expect((await getValidationErrors(ful))?.evidenceUrls).toBeDefined();
  });
});

describe("M-01: Donation reversal conditional validation", () => {
  it("does not require reversal fields for ordinary SUCCEEDED donations", async () => {
    const doc = new Donation({
      donorUserId: oid(),
      campaignId: oid(),
      ngoProfileId: oid(),
      amountMinor: 25000,
      currency: "INR",
      isSandbox: true,
      sandboxTransactionRef: "SS-SBX-OK-1",
      idempotencyKey: "idem-ok-123456",
      status: "SUCCEEDED",
    });
    expect(await getValidationErrors(doc)).toBeUndefined();
  });

  it("requires reversalReason, reversedBy, and reversedAt when status is REVERSED", async () => {
    const missing = new Donation({
      donorUserId: oid(),
      campaignId: oid(),
      ngoProfileId: oid(),
      amountMinor: 25000,
      currency: "INR",
      isSandbox: true,
      sandboxTransactionRef: "SS-SBX-REV-1",
      idempotencyKey: "idem-rev-123456",
      status: "REVERSED",
    });
    const errs = await getValidationErrors(missing);
    expect(errs?.reversalReason).toBeDefined();
    expect(errs?.reversedBy).toBeDefined();
    expect(errs?.reversedAt).toBeDefined();

    const complete = new Donation({
      donorUserId: oid(),
      campaignId: oid(),
      ngoProfileId: oid(),
      amountMinor: 25000,
      currency: "INR",
      isSandbox: true,
      sandboxTransactionRef: "SS-SBX-REV-2",
      idempotencyKey: "idem-rev-654321",
      status: "REVERSED",
      reversalReason: "Duplicate simulated transaction",
      reversedBy: oid(),
      reversedAt: new Date(),
    });
    expect(await getValidationErrors(complete)).toBeUndefined();
  });
});

describe("M-02: Volunteer availability HH:mm time validation", () => {
  it("accepts endTime > startTime and rejects equal or earlier endTime", async () => {
    const valid = new VolunteerProfile({
      userId: oid(),
      preferredLocation: {
        city: "Kochi",
        state: "KL",
        country: "IN",
        remoteAvailable: false,
      },
      availability: [{ dayOfWeek: 6, startTime: "09:00", endTime: "13:30" }],
    });
    expect(await getValidationErrors(valid)).toBeUndefined();

    const equal = new VolunteerProfile({
      userId: oid(),
      preferredLocation: {
        city: "Kochi",
        state: "KL",
        country: "IN",
        remoteAvailable: false,
      },
      availability: [{ dayOfWeek: 6, startTime: "09:00", endTime: "09:00" }],
    });
    expect(
      (await getValidationErrors(equal))?.["availability.0.endTime"]
    ).toBeDefined();

    const reversed = new VolunteerProfile({
      userId: oid(),
      preferredLocation: {
        city: "Kochi",
        state: "KL",
        country: "IN",
        remoteAvailable: false,
      },
      availability: [{ dayOfWeek: 6, startTime: "17:00", endTime: "09:00" }],
    });
    expect(
      (await getValidationErrors(reversed))?.["availability.0.endTime"]
    ).toBeDefined();
  });
});

describe("M-03: AuditLog and ConsentRecord immutability safeguards", () => {
  it("registers mutation-blocking pre hooks on AuditLog and ConsentRecord", () => {
    const blockedOps = [
      "updateOne",
      "updateMany",
      "findOneAndUpdate",
      "replaceOne",
      "deleteOne",
      "deleteMany",
      "findOneAndDelete",
    ];

    for (const modelRef of [AuditLog, ConsentRecord]) {
      const hooks = (
        modelRef.schema as unknown as {
          s: { hooks: { _pres: Map<string, unknown[]> } };
        }
      ).s.hooks._pres;
      for (const op of blockedOps) {
        expect(hooks.get(op)?.length ?? 0).toBeGreaterThanOrEqual(1);
      }
      expect(hooks.get("save")?.length ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  it("still allows creating and validating new AuditLog and ConsentRecord documents", async () => {
    const audit = new AuditLog({
      action: "campaign.created",
      entityType: "campaigns",
      metadata: { status: "DRAFT" },
    });
    expect(await getValidationErrors(audit)).toBeUndefined();

    const consent = new ConsentRecord({
      userId: oid(),
      consentType: "DATA_PROCESSING_TERMS",
      status: "GRANTED",
      policyVersion: "1.0",
    });
    expect(await getValidationErrors(consent)).toBeUndefined();
  });
});

describe("H-01: initializeDatabase.ts safety safeguards", () => {
  it("explicitly disables autoCreate and autoIndex and never calls drop methods", () => {
    const scriptPath = path.resolve(
      __dirname,
      "../../src/scripts/initializeDatabase.ts"
    );
    const src = fs.readFileSync(scriptPath, "utf8");
    expect(src).toContain("autoCreate: false");
    expect(src).toContain("autoIndex: false");
    expect(src).toContain("ModelRef.createIndexes()");
    expect(src).not.toMatch(/\.dropDatabase\s*\(|\.dropCollection\s*\(|\.drop\s*\(/);
  });
});
