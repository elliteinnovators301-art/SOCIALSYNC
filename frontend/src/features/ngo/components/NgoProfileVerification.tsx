"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type { NgoVerificationDetailsDto } from "../types/ngo.types";

interface DocRow {
  docType: string;
  fileUrl: string;
}

export function NgoProfileVerification() {
  const { activeNgoId, activeNgo, refreshWorkspace } = useNgoWorkspace();
  const isCreateMode = !activeNgoId;

  const [organizationName, setOrganizationName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [description, setDescription] = useState("");
  const [focusAreasText, setFocusAreasText] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState("India");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [verification, setVerification] = useState<NgoVerificationDetailsDto | null>(null);
  const [docs, setDocs] = useState<DocRow[]>([
    { docType: "Registration Certificate", fileUrl: "" },
  ]);
  const [submittingDocs, setSubmittingDocs] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docSuccess, setDocSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!activeNgo) return;
    setOrganizationName(activeNgo.organizationName ?? "");
    setRegistrationNumber(activeNgo.registrationNumber ?? "");
    setDescription(activeNgo.description ?? "");
    setFocusAreasText((activeNgo.focusAreas ?? []).join(", "));
    setLine1(activeNgo.address?.line1 ?? "");
    setCity(activeNgo.address?.city ?? "");
    setStateName(activeNgo.address?.state ?? "");
    setPostalCode(activeNgo.address?.postalCode ?? "");
    setCountry(activeNgo.address?.country ?? "India");
    setContactEmail(activeNgo.contactEmail ?? "");
    setContactPhone(activeNgo.contactPhone ?? "");
    setWebsiteUrl(activeNgo.websiteUrl ?? "");
  }, [activeNgo]);

  const loadVerification = useCallback(async () => {
    if (!activeNgoId) return;
    try {
      const res = await ngoApi.getVerification(activeNgoId);
      if (res.data?.verification) {
        setVerification(res.data.verification);
      }
    } catch {
      // Optional if role lacks NGO_READ_VERIFICATION_DOCS
    }
  }, [activeNgoId]);

  useEffect(() => {
    void loadVerification();
  }, [loadVerification]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (organizationName.trim().length < 3 || description.trim().length < 10) {
      setSaveError("Organization name (3+ chars) and description (10+ chars) are required.");
      return;
    }

    const focusAreas = focusAreasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const address = {
      line1: line1.trim(),
      city: city.trim(),
      state: stateName.trim(),
      ...(postalCode.trim() ? { postalCode: postalCode.trim() } : {}),
      country: country.trim(),
    };

    setSaving(true);
    try {
      if (isCreateMode) {
        await ngoApi.createNgo({
          organizationName: organizationName.trim(),
          registrationNumber: registrationNumber.trim(),
          description: description.trim(),
          focusAreas,
          address,
          contactEmail: contactEmail.trim(),
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
          ...(websiteUrl.trim() ? { websiteUrl: websiteUrl.trim() } : {}),
        });
        setSaveSuccess("NGO profile created! Your workspace is now active and pending verification.");
      } else {
        await ngoApi.updateNgo(activeNgoId!, {
          organizationName: organizationName.trim(),
          description: description.trim(),
          focusAreas,
          address,
          contactEmail: contactEmail.trim(),
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
          ...(websiteUrl.trim() ? { websiteUrl: websiteUrl.trim() } : {}),
        });
        setSaveSuccess("NGO profile updated successfully.");
      }
      await refreshWorkspace();
    } catch (err) {
      setSaveError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitDocs(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setDocError(null);
    setDocSuccess(null);

    const cleanDocs = docs
      .map((d) => ({ docType: d.docType.trim(), fileUrl: d.fileUrl.trim() }))
      .filter((d) => d.docType && d.fileUrl);

    if (cleanDocs.length === 0) {
      setDocError("Provide at least one document type and valid URL.");
      return;
    }

    setSubmittingDocs(true);
    try {
      const res = await ngoApi.submitVerificationDocs(activeNgoId, cleanDocs);
      if (res.data?.verification) {
        setVerification(res.data.verification);
      }
      setDocSuccess("Verification documents submitted for moderator review.");
      await refreshWorkspace();
    } catch (err) {
      setDocError(mapErrorToUserMessage(err));
    } finally {
      setSubmittingDocs(false);
    }
  }

  return (
    <div className="space-y-6">
      {activeNgo && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-surface-line bg-white p-6">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-ink-900">
              {activeNgo.organizationName}
            </h2>
            <p className="text-xs text-ink-500">
              Registration No: <code>{activeNgo.registrationNumber}</code>
            </p>
            {verification?.verificationNotes && (
              <p className="text-xs text-ink-600 pt-1">
                <strong>Moderator notes:</strong> {verification.verificationNotes}
              </p>
            )}
          </div>
          <StatusBadge status={activeNgo.verificationStatus} />
        </section>
      )}

      {/* Profile Form */}
      <form
        onSubmit={(e) => void handleSaveProfile(e)}
        className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5"
      >
        <h3 className="text-lg font-bold text-ink-900">
          {isCreateMode ? "Register Your NGO Profile" : "Organization Details"}
        </h3>

        {saveSuccess && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-forest-200 bg-forest-50 p-3 text-sm text-forest-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" />
            <span>{saveSuccess}</span>
          </div>
        )}
        {saveError && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
            <span>{saveError}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="ngo-name" className="text-sm font-medium text-ink-900">
              Organization Name *
            </label>
            <input
              id="ngo-name"
              required
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-reg" className="text-sm font-medium text-ink-900">
              Registration Number *
            </label>
            <input
              id="ngo-reg"
              required
              disabled={!isCreateMode}
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm disabled:opacity-60 focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="ngo-desc" className="text-sm font-medium text-ink-900">
            Mission &amp; Description *
          </label>
          <textarea
            id="ngo-desc"
            required
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="ngo-focus" className="text-sm font-medium text-ink-900">
              Focus Areas (comma-separated)
            </label>
            <input
              id="ngo-focus"
              value={focusAreasText}
              onChange={(e) => setFocusAreasText(e.target.value)}
              placeholder="Healthcare, Education, Disaster Relief"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-email" className="text-sm font-medium text-ink-900">
              Contact Email *
            </label>
            <input
              id="ngo-email"
              type="email"
              required
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="ngo-phone" className="text-sm font-medium text-ink-900">
              Contact Phone
            </label>
            <input
              id="ngo-phone"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-web" className="text-sm font-medium text-ink-900">
              Website URL
            </label>
            <input
              id="ngo-web"
              type="url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://yourngo.org"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2 space-y-1.5">
            <label htmlFor="ngo-line1" className="text-sm font-medium text-ink-900">
              Address Line 1 *
            </label>
            <input
              id="ngo-line1"
              required
              value={line1}
              onChange={(e) => setLine1(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-city" className="text-sm font-medium text-ink-900">
              City *
            </label>
            <input
              id="ngo-city"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-state" className="text-sm font-medium text-ink-900">
              State *
            </label>
            <input
              id="ngo-state"
              required
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="ngo-postal" className="text-sm font-medium text-ink-900">
              Postal Code
            </label>
            <input
              id="ngo-postal"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="ngo-country" className="text-sm font-medium text-ink-900">
              Country *
            </label>
            <input
              id="ngo-country"
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm focus:border-forest-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{isCreateMode ? "Create NGO Profile" : "Save Changes"}</span>
          </button>
        </div>
      </form>

      {/* Verification Documents */}
      {!isCreateMode && (
        <form
          onSubmit={(e) => void handleSubmitDocs(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-ink-900">
                Verification Documents
              </h3>
              <p className="text-xs text-ink-500">
                Submit secure document URLs (e.g., 80G / 12A / registration certificate) for moderator review.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDocs((prev) => [...prev, { docType: "", fileUrl: "" }])}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-line bg-white px-3.5 py-2 text-xs font-semibold text-forest-700 hover:bg-forest-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Row</span>
            </button>
          </div>

          {verification?.verificationDocuments &&
            verification.verificationDocuments.length > 0 && (
              <div className="rounded-2xl border border-surface-line bg-surface-soft p-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                  Previously Submitted Documents
                </p>
                <ul className="space-y-1.5 text-xs">
                  {verification.verificationDocuments.map((d, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink-900">{d.docType}</span>
                      <span className="truncate text-ink-500">{d.fileUrl}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

          {docSuccess && (
            <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 p-3 text-sm text-forest-900">
              {docSuccess}
            </div>
          )}
          {docError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {docError}
            </div>
          )}

          <div className="space-y-3">
            {docs.map((doc, idx) => (
              <div key={idx} className="grid gap-3 sm:grid-cols-12">
                <input
                  value={doc.docType}
                  onChange={(e) =>
                    setDocs((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, docType: e.target.value } : row))
                    )
                  }
                  placeholder="Document type (e.g., 12A Certificate)"
                  aria-label={`Document type ${idx + 1}`}
                  className="sm:col-span-4 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
                />
                <input
                  value={doc.fileUrl}
                  onChange={(e) =>
                    setDocs((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, fileUrl: e.target.value } : row))
                    )
                  }
                  placeholder="https://example.org/docs/certificate.pdf"
                  aria-label={`Document URL ${idx + 1}`}
                  className="sm:col-span-7 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setDocs((prev) => prev.filter((_, i) => i !== idx))}
                  disabled={docs.length === 1}
                  aria-label={`Remove document row ${idx + 1}`}
                  className="sm:col-span-1 inline-flex h-10 items-center justify-center rounded-xl border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingDocs}
              className="inline-flex items-center gap-2 rounded-xl bg-tealbrand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-tealbrand-700 disabled:opacity-60"
            >
              <FileUp className="h-4 w-4" />
              <span>{submittingDocs ? "Submitting…" : "Submit Documents"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
