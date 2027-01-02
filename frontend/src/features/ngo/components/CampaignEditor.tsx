"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { CATEGORY_LABELS } from "@/lib/format";
import type { CampaignCategory } from "@/types/public.types";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";

const CATEGORIES = Object.keys(CATEGORY_LABELS) as CampaignCategory[];

function isSafeImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/uploads/")) return !trimmed.includes("..");
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function CampaignEditor({ campaignId }: { campaignId?: string }) {
  const router = useRouter();
  const { activeNgoId } = useNgoWorkspace();
  const isEdit = Boolean(campaignId);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<CampaignCategory>("HEALTHCARE");
  const [goalAmountMajor, setGoalAmountMajor] = useState("50000");
  const [currency, setCurrency] = useState("INR");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("India");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [coverImageAlt, setCoverImageAlt] = useState("");

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEdit || !activeNgoId || !campaignId) return;
    let active = true;
    setLoading(true);
    ngoApi
      .getCampaign(activeNgoId, campaignId)
      .then((res) => {
        if (!active || !res.data?.campaign) return;
        const c = res.data.campaign;
        setTitle(c.title);
        setSummary(c.summary);
        setDescription(c.description);
        setCategory(c.category);
        setGoalAmountMajor(String(Math.round(c.goalAmountMinor / 100)));
        setCurrency(c.currency);
        setCity(c.location.city);
        setStateName(c.location.state);
        setCountry(c.location.country);
        setStartDate(c.startDate.slice(0, 10));
        setEndDate(c.endDate.slice(0, 10));
        const cover = c.images?.find((img) => img.isCover) ?? c.images?.[0];
        if (cover) {
          setCoverImageUrl(cover.url);
          setCoverImageAlt(cover.altText ?? "");
        }
      })
      .catch((err) => {
        if (active) setError(mapErrorToUserMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isEdit, activeNgoId, campaignId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId) return;
    setError(null);

    const goalMajor = Number(goalAmountMajor);
    if (!Number.isFinite(goalMajor) || goalMajor <= 0) {
      setError("Funding goal must be a positive amount.");
      return;
    }
    if (!startDate || !endDate || new Date(endDate) <= new Date(startDate)) {
      setError("End date must be later than start date.");
      return;
    }
    if (coverImageUrl.trim() && !isSafeImageUrl(coverImageUrl)) {
      setError("Cover image URL must be a valid http(s):// URL or /uploads/ path.");
      return;
    }

    const images = coverImageUrl.trim()
      ? [
          {
            url: coverImageUrl.trim(),
            ...(coverImageAlt.trim() ? { altText: coverImageAlt.trim() } : {}),
            isCover: true,
          },
        ]
      : undefined;

    setSaving(true);
    try {
      const location = {
        city: city.trim(),
        state: stateName.trim(),
        country: country.trim(),
      };
      if (isEdit && campaignId) {
        await ngoApi.updateCampaign(activeNgoId, campaignId, {
          title: title.trim(),
          summary: summary.trim(),
          description: description.trim(),
          category,
          ...(images ? { images } : {}),
          goalAmountMinor: Math.round(goalMajor * 100),
          location,
          startDate: new Date(startDate).toISOString(),
          endDate: new Date(endDate).toISOString(),
        });
      } else {
        await ngoApi.createCampaign(activeNgoId, {
          title: title.trim(),
          summary: summary.trim(),
          description: description.trim(),
          category,
          ...(images ? { images } : {}),
          currency: currency.trim().toUpperCase(),
          goalAmountMinor: Math.round(goalMajor * 100),
          location,
          startDate: new Date(startDate).toISOString(),
          endDate: new Date(endDate).toISOString(),
        });
      }
      router.push("/ngo/campaigns");
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-3xl border border-surface-line bg-white" />;
  }

  return (
    <div className="space-y-5">
      <Link
        href="/ngo/campaigns"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Campaigns</span>
      </Link>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5"
      >
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="camp-title" className="text-sm font-medium text-ink-900">
              Campaign Title *
            </label>
            <input
              id="camp-title"
              required
              minLength={5}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Clean Drinking Water for Rural Schools"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="camp-summary" className="text-sm font-medium text-ink-900">
              Short Summary *
            </label>
            <input
              id="camp-summary"
              required
              minLength={10}
              maxLength={300}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="camp-desc" className="text-sm font-medium text-ink-900">
              Full Description *
            </label>
            <textarea
              id="camp-desc"
              required
              minLength={20}
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="camp-cat" className="text-sm font-medium text-ink-900">
              Category *
            </label>
            <select
              id="camp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as CampaignCategory)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2 space-y-1.5">
              <label htmlFor="camp-goal" className="text-sm font-medium text-ink-900">
                Funding Goal *
              </label>
              <input
                id="camp-goal"
                type="number"
                min={1}
                required
                value={goalAmountMajor}
                onChange={(e) => setGoalAmountMajor(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="camp-cur" className="text-sm font-medium text-ink-900">
                Currency
              </label>
              <input
                id="camp-cur"
                disabled={isEdit}
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm disabled:opacity-60"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="camp-city" className="text-sm font-medium text-ink-900">
              City *
            </label>
            <input
              id="camp-city"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="camp-state" className="text-sm font-medium text-ink-900">
              State *
            </label>
            <input
              id="camp-state"
              required
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="camp-country" className="text-sm font-medium text-ink-900">
              Country *
            </label>
            <input
              id="camp-country"
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="camp-start" className="text-sm font-medium text-ink-900">
                Start Date *
              </label>
              <input
                id="camp-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="camp-end" className="text-sm font-medium text-ink-900">
                End Date *
              </label>
              <input
                id="camp-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="camp-image-url" className="text-sm font-medium text-ink-900">
              Cover Image URL (optional)
            </label>
            <input
              id="camp-image-url"
              type="text"
              value={coverImageUrl}
              onChange={(e) => setCoverImageUrl(e.target.value)}
              placeholder="https://example.org/campaign-cover.jpg"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="camp-image-alt" className="text-sm font-medium text-ink-900">
              Cover Image Alt Text (optional)
            </label>
            <input
              id="camp-image-alt"
              type="text"
              maxLength={200}
              value={coverImageAlt}
              onChange={(e) => setCoverImageAlt(e.target.value)}
              placeholder="Describe the cover image for accessibility"
              className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <Link
            href="/ngo/campaigns"
            className="rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{isEdit ? "Save Campaign" : "Create Draft"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
