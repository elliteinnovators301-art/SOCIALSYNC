"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { StatusBadge } from "@/components/common/StatusBadge";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  RequirementStatus,
  ResourceCategory,
  TenantCampaignDto,
  UrgencyLevel,
} from "../types/ngo.types";

const CATEGORIES: ResourceCategory[] = [
  "FOOD_KITS",
  "BLANKETS",
  "MEDICAL_SUPPLIES",
  "CLOTHING",
  "EDUCATIONAL_MATERIALS",
  "ESSENTIAL_SUPPLIES",
  "SHELTER_MATERIALS",
  "HYGIENE_KITS",
  "OTHER",
];

const URGENCIES: UrgencyLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export function RequirementEditor({ requirementId }: { requirementId?: string }) {
  const router = useRouter();
  const { activeNgoId } = useNgoWorkspace();
  const isEdit = Boolean(requirementId);

  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [category, setCategory] = useState<ResourceCategory>("FOOD_KITS");
  const [resourceName, setResourceName] = useState("");
  const [description, setDescription] = useState("");
  const [unit, setUnit] = useState("kits");
  const [requiredQuantity, setRequiredQuantity] = useState("100");
  const [onHandQuantity, setOnHandQuantity] = useState("0");
  const [urgency, setUrgency] = useState<UrgencyLevel>("HIGH");
  const [skillsText, setSkillsText] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("India");
  const [requiredByDate, setRequiredByDate] = useState("");

  const [currentStatus, setCurrentStatus] = useState<RequirementStatus | null>(
    null
  );
  const [statusTarget, setStatusTarget] = useState<
    "CANCELLED" | "EXPIRED" | null
  >(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeNgoId) return;
    ngoApi
      .listCampaigns(activeNgoId, { page: 1, limit: 50 })
      .then((res) => setCampaigns(res.data?.items ?? []))
      .catch(() => {});

    if (isEdit && requirementId) {
      ngoApi
        .listRequirements(activeNgoId, { page: 1, limit: 100 })
        .then((res) => {
          const match = res.data?.items.find((r) => r._id === requirementId);
          if (!match) return;
          setCategory(match.category);
          setResourceName(match.resourceName);
          setDescription(match.description ?? "");
          setUnit(match.unit);
          setRequiredQuantity(String(match.requiredQuantity));
          setOnHandQuantity(String(match.onHandQuantity));
          setUrgency(match.urgency);
          setCity(match.location.city);
          setStateName(match.location.state);
          setCountry(match.location.country);
          setRequiredByDate(match.requiredByDate.slice(0, 10));
          setCurrentStatus(match.status);
        })
        .catch(() => {});
    }
  }, [activeNgoId, isEdit, requirementId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setError(null);

    const reqQty = Number(requiredQuantity);
    const onHand = Number(onHandQuantity);
    if (onHand > reqQty) {
      setError("On-hand quantity cannot exceed required quantity.");
      return;
    }

    setSaving(true);
    try {
      if (isEdit && requirementId) {
        await ngoApi.updateRequirement(activeNgoId, requirementId, {
          requiredQuantity: reqQty,
          onHandQuantity: onHand,
          urgency,
          ...(description.trim() ? { description: description.trim() } : {}),
        });
      } else {
        await ngoApi.createRequirement(activeNgoId, {
          ...(campaignId ? { campaignId } : {}),
          category,
          resourceName: resourceName.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          unit: unit.trim(),
          requiredQuantity: reqQty,
          onHandQuantity: onHand,
          urgency,
          requiredSkills: skillsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          location: {
            city: city.trim(),
            state: stateName.trim(),
            country: country.trim(),
          },
          requiredByDate: new Date(requiredByDate).toISOString(),
        });
      }
      router.push("/ngo/requirements");
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!activeNgoId || !requirementId || !statusTarget || updatingStatus) return;
    setUpdatingStatus(true);
    setError(null);
    try {
      await ngoApi.updateRequirement(activeNgoId, requirementId, {
        status: statusTarget,
      });
      setStatusTarget(null);
      router.push("/ngo/requirements");
    } catch (err) {
      setError(mapErrorToUserMessage(err));
      setStatusTarget(null);
    } finally {
      setUpdatingStatus(false);
    }
  }

  const canTransitionStatus =
    isEdit &&
    (currentStatus === "OPEN" || currentStatus === "PARTIALLY_FULFILLED");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/ngo/requirements"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Requirements</span>
        </Link>
        {isEdit && currentStatus && <StatusBadge status={currentStatus} />}
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5"
      >
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 text-status-error" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="req-name" className="text-sm font-medium text-ink-900">
              Resource Name *
            </label>
            <input
              id="req-name"
              required
              disabled={isEdit}
              value={resourceName}
              onChange={(e) => setResourceName(e.target.value)}
              placeholder="e.g., Family Dry Ration Kits"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="req-cat" className="text-sm font-medium text-ink-900">
              Category *
            </label>
            <select
              id="req-cat"
              disabled={isEdit}
              value={category}
              onChange={(e) => setCategory(e.target.value as ResourceCategory)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm disabled:opacity-60"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {humanizeLabel(c)}
                </option>
              ))}
            </select>
          </div>

          {!isEdit && (
            <div className="space-y-1.5">
              <label htmlFor="req-camp" className="text-sm font-medium text-ink-900">
                Linked Campaign (optional)
              </label>
              <select
                id="req-camp"
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              >
                <option value="">None</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="req-urg" className="text-sm font-medium text-ink-900">
              Urgency *
            </label>
            <select
              id="req-urg"
              value={urgency}
              onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              {URGENCIES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="req-qty" className="text-sm font-medium text-ink-900">
              Required Quantity *
            </label>
            <input
              id="req-qty"
              type="number"
              min={1}
              required
              value={requiredQuantity}
              onChange={(e) => setRequiredQuantity(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="req-hand" className="text-sm font-medium text-ink-900">
              On-Hand Quantity
            </label>
            <input
              id="req-hand"
              type="number"
              min={0}
              required
              value={onHandQuantity}
              onChange={(e) => setOnHandQuantity(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          {!isEdit && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="req-unit" className="text-sm font-medium text-ink-900">
                  Unit *
                </label>
                <input
                  id="req-unit"
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="req-date" className="text-sm font-medium text-ink-900">
                  Required By Date *
                </label>
                <input
                  id="req-date"
                  type="date"
                  required
                  value={requiredByDate}
                  onChange={(e) => setRequiredByDate(e.target.value)}
                  className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
                />
              </div>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City *"
                aria-label="City"
                className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
              <input
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="State *"
                aria-label="State"
                className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
              <input
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Country *"
                aria-label="Country"
                className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
              <input
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Optional skills (comma-separated)"
                aria-label="Required skills"
                className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </>
          )}

          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Additional details or delivery instructions…"
            aria-label="Description"
            className="sm:col-span-2 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {canTransitionStatus ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusTarget("CANCELLED")}
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                Cancel Requirement
              </button>
              <button
                type="button"
                onClick={() => setStatusTarget("EXPIRED")}
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Mark Expired
              </button>
            </div>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2.5">
            <Link
              href="/ngo/requirements"
              className="rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{isEdit ? "Update Requirement" : "Create Requirement"}</span>
            </button>
          </div>
        </div>
      </form>

      {statusTarget && (
        <ConfirmDecisionModal
          open={true}
          title={
            statusTarget === "CANCELLED"
              ? "Cancel Requirement"
              : "Mark Requirement Expired"
          }
          description={
            statusTarget === "CANCELLED"
              ? `Cancel "${resourceName}"? Existing fulfillment records and audit history will be preserved, and new fulfillments will be blocked.`
              : `Mark "${resourceName}" as EXPIRED? Existing fulfillment records and audit history will be preserved, and new fulfillments will be blocked.`
          }
          actionLabel={
            statusTarget === "CANCELLED"
              ? "Cancel Requirement"
              : "Mark Expired"
          }
          tone={statusTarget === "CANCELLED" ? "danger" : "warning"}
          showNotes={false}
          isSubmitting={updatingStatus}
          onConfirm={() => void handleConfirmStatusChange()}
          onClose={() => !updatingStatus && setStatusTarget(null)}
        />
      )}
    </div>
  );
}
