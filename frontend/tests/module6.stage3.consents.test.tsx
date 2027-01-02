import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "@/providers/AuthProvider";
import type { AuthContextValue, SafeUserDto } from "@/features/auth/types/auth.types";
import {
  consentApi,
  normalizeConsentRecord,
} from "@/features/consents/services/consent.api";
import {
  computeEffectiveConsents,
  mapConsentErrorMessage,
} from "@/features/consents/utils/consent-format";
import { MyConsentsSection } from "@/features/consents/components/MyConsentsSection";
import { CampaignConsentsPanel } from "@/features/consents/components/CampaignConsentsPanel";
import { ApiClientError } from "@/lib/api/api-client";

const USER_ID = "507f1f77bcf86cd799439011";
const NGO_ID = "507f1f77bcf86cd799439012";
const CAMP_ID = "507f1f77bcf86cd799439013";
const REC_1 = "507f1f77bcf86cd799439021";
const REC_2 = "507f1f77bcf86cd799439022";
const REC_3 = "507f1f77bcf86cd799439023";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeAuth(user: SafeUserDto | null): AuthContextValue {
  return {
    user,
    isAuthenticated: Boolean(user),
    isLoading: false,
    isInitialized: true,
    sessionNotice: null,
    clearSessionNotice: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn().mockResolvedValue({ serverRevoked: true }),
    logoutAll: vi.fn().mockResolvedValue({ serverRevoked: true }),
    refreshSession: vi.fn().mockResolvedValue(true),
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
    verifyEmail: vi.fn(),
    resendVerification: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
  };
}

const sampleUser: SafeUserDto = {
  id: USER_ID,
  fullName: "Consent Tester",
  email: "consent@example.org",
  role: "DONOR",
  accountStatus: "ACTIVE",
  emailVerified: true,
};

describe("Module 6 Stage 3 — Consent API & Utilities", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes both safe DTOs (id) and legacy raw records (_id) and rejects invalid payloads", () => {
    const safe = normalizeConsentRecord({
      id: REC_1,
      userId: USER_ID,
      consentType: "COMMUNICATIONS",
      status: "GRANTED",
      policyVersion: "1.0",
      consentedAt: "2027-01-01T10:00:00.000Z",
    });
    expect(safe.id).toBe(REC_1);

    const legacy = normalizeConsentRecord({
      _id: REC_2,
      userId: USER_ID,
      consentType: "DATA_PROCESSING_TERMS",
      status: "GRANTED",
      policyVersion: "1.0",
      consentedAt: "2027-01-01T09:00:00.000Z",
    });
    expect(legacy.id).toBe(REC_2);

    expect(() =>
      normalizeConsentRecord({
        id: REC_1,
        userId: USER_ID,
        consentType: "UNKNOWN_TYPE",
        status: "GRANTED",
        policyVersion: "1.0",
        consentedAt: "2027-01-01T10:00:00.000Z",
      })
    ).toThrow(ApiClientError);
  });

  it("computes effective append-only status and hides raw server error messages", () => {
    const effective = computeEffectiveConsents([
      {
        id: REC_1,
        userId: USER_ID,
        consentType: "COMMUNICATIONS",
        status: "GRANTED",
        policyVersion: "1.0",
        consentedAt: "2027-01-01T10:00:00.000Z",
      },
      {
        id: REC_2,
        userId: USER_ID,
        consentType: "COMMUNICATIONS",
        status: "WITHDRAWN",
        policyVersion: "1.0",
        consentedAt: "2027-01-01T11:00:00.000Z",
        withdrawnAt: "2027-01-01T11:00:00.000Z",
      },
    ]);
    expect(effective.get("COMMUNICATIONS:")?.status).toBe("WITHDRAWN");

    const msg = mapConsentErrorMessage(
      new ApiClientError({
        message: "Internal DB trace secret-abc",
        statusCode: 500,
        code: "INTERNAL_SERVER_ERROR",
      })
    );
    expect(msg).not.toContain("secret-abc");
  });

  it("rejects invalid campaignId client-side before sending network requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(consentApi.listCampaignConsents("bad-id")).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_ID",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("Module 6 Stage 3 — MyConsentsSection & CampaignConsentsPanel UI", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders self consent statuses, appends grant/withdraw decisions, and handles error/retry", async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    const records = [
      {
        _id: REC_1,
        userId: USER_ID,
        consentType: "DATA_PROCESSING_TERMS",
        status: "GRANTED",
        policyVersion: "1.0",
        consentedAt: "2027-01-01T09:00:00.000Z",
      },
    ];

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/consents/me")) {
        if (shouldFail) {
          return Promise.resolve(
            jsonResponse(
              { success: false, message: "Internal stack secret" },
              500
            )
          );
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            message: "ok",
            data: {
              items: records,
              pagination: {
                page: 1,
                limit: 10,
                total: records.length,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          })
        );
      }
      if (url.endsWith("/consents") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        const created = {
          _id: REC_2,
          userId: USER_ID,
          consentType: body.consentType,
          status: body.status,
          policyVersion: "1.0",
          consentedAt: "2027-01-01T12:00:00.000Z",
        };
        records.unshift(created);
        return Promise.resolve(
          jsonResponse({ success: true, message: "ok", data: { consent: created } }, 201)
        );
      }
      return Promise.resolve(jsonResponse({ success: true, message: "ok" }));
    });

    render(
      <AuthContext.Provider value={makeAuth(sampleUser)}>
        <MyConsentsSection />
      </AuthContext.Provider>
    );

    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent("Internal stack secret");

    shouldFail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("GRANTED (v1.0)")).toBeInTheDocument();

    // Grant first self-manageable consent (Public Donor Display)
    const grantButtons = screen.getAllByRole("button", { name: "Grant" });
    await user.click(grantButtons[0]);

    expect(
      await screen.findByText(/Historical entries remain immutable/i)
    ).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Withdraw" })).toBeInTheDocument();
  });

  it("supports campaign consent recording, filtering, and linking only active GRANTED records", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes(`/ngos/${NGO_ID}/consents/beneficiary`) && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              success: true,
              message: "ok",
              data: {
                consent: {
                  _id: REC_3,
                  userId: USER_ID,
                  consentType: "BENEFICIARY_MEDIA_PUBLICATION",
                  status: "GRANTED",
                  policyVersion: "1.0",
                  campaignId: CAMP_ID,
                  consentedAt: "2027-01-01T13:00:00.000Z",
                },
              },
            },
            201
          )
        );
      }
      return Promise.resolve(
        jsonResponse({
          success: true,
          message: "ok",
          data: {
            items: [
              {
                id: REC_1,
                userId: USER_ID,
                consentType: "BENEFICIARY_STORY_PUBLICATION",
                status: "GRANTED",
                policyVersion: "1.0",
                campaignId: CAMP_ID,
                consentedAt: "2027-01-01T10:00:00.000Z",
              },
              {
                id: REC_2,
                userId: USER_ID,
                consentType: "BENEFICIARY_STORY_PUBLICATION",
                status: "WITHDRAWN",
                policyVersion: "1.0",
                campaignId: CAMP_ID,
                consentedAt: "2027-01-01T11:00:00.000Z",
                withdrawnAt: "2027-01-01T11:00:00.000Z",
              },
            ],
            pagination: {
              page: 1,
              limit: 10,
              total: 2,
              totalPages: 1,
              hasNextPage: false,
              hasPrevPage: false,
            },
          },
        })
      );
    });

    render(
      <CampaignConsentsPanel
        campaignId={CAMP_ID}
        ngoId={NGO_ID}
        allowRecord={true}
        selectedConsentIds={[]}
        onToggleSelectConsentId={onToggle}
      />
    );

    const cb1 = await screen.findByLabelText(`Link consent …${REC_1.slice(-6)}`);
    const cb2 = screen.getByLabelText(`Link consent …${REC_2.slice(-6)}`);
    // Both disabled because REC_1 was superseded by WITHDRAWN REC_2!
    expect(cb1).toBeDisabled();
    expect(cb2).toBeDisabled();

    // Record new consent through authorized form
    await user.click(screen.getByRole("button", { name: "Record Consent" }));
    await user.type(screen.getByLabelText("Beneficiary User ID"), USER_ID);
    await user.selectOptions(
      screen.getByLabelText("Consent Category"),
      "BENEFICIARY_MEDIA_PUBLICATION"
    );
    await user.click(screen.getByRole("button", { name: "Append Consent Record" }));

    await waitFor(() => {
      expect(
        screen.getByText("Beneficiary consent record appended immutably.")
      ).toBeInTheDocument();
    });
  });

  it("hides recording form in moderator read-only mode", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        message: "ok",
        data: {
          items: [],
          pagination: {
            page: 1,
            limit: 10,
            total: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPrevPage: false,
          },
        },
      })
    );

    render(<CampaignConsentsPanel campaignId={CAMP_ID} allowRecord={false} />);

    expect(
      await screen.findByText("No consent records found for this campaign.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Record Consent" })
    ).not.toBeInTheDocument();
  });
});
