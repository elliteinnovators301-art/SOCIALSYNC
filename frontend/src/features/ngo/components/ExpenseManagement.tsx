"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { ConfirmDecisionModal } from "@/components/common/ConfirmDecisionModal";
import { DataTable, type DataTableColumn } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { mapErrorToUserMessage } from "@/lib/api/api-client";
import { formatMinorCurrency, formatShortDate, humanizeLabel } from "@/lib/format";
import { useNgoWorkspace } from "../context/NgoWorkspaceContext";
import { ngoApi } from "../services/ngo.api";
import type {
  ExpenseCategory,
  TenantCampaignDto,
  TenantExpenseDto,
} from "../types/ngo.types";

const CATEGORIES: ExpenseCategory[] = [
  "SUPPLIES",
  "LOGISTICS",
  "MEDICAL",
  "STAFF_FIELD",
  "OPERATIONS",
  "OTHER",
];

export function ExpenseManagement() {
  const { activeNgoId } = useNgoWorkspace();
  const [expenses, setExpenses] = useState<TenantExpenseDto[]>([]);
  const [campaigns, setCampaigns] = useState<TenantCampaignDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("SUPPLIES");
  const [amountMajor, setAmountMajor] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const [voidTarget, setVoidTarget] = useState<TenantExpenseDto | null>(null);
  const [voiding, setVoiding] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeNgoId) return;
    setLoading(true);
    setError(null);
    try {
      const [expRes, campRes] = await Promise.all([
        ngoApi.listExpenses(activeNgoId, { page: 1, limit: 50 }),
        ngoApi.listCampaigns(activeNgoId, { page: 1, limit: 50 }),
      ]);
      setExpenses(expRes.data?.items ?? []);
      const campItems = campRes.data?.items ?? [];
      setCampaigns(campItems);
      if (campItems.length > 0 && !campaignId) setCampaignId(campItems[0].id);
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeNgoId, campaignId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeNgoId || !campaignId) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await ngoApi.createExpense(activeNgoId, campaignId, {
        category,
        amountMinor: Math.round(Number(amountMajor) * 100),
        currency: "INR",
        description: description.trim(),
        ...(vendorName.trim() ? { vendorName: vendorName.trim() } : {}),
        expenseDate: new Date(expenseDate).toISOString(),
        ...(receiptUrl.trim() ? { receiptUrl: receiptUrl.trim() } : {}),
      });
      setShowForm(false);
      setAmountMajor("");
      setVendorName("");
      setDescription("");
      setReceiptUrl("");
      setFeedback("Expense recorded and queued for moderator verification.");
      await loadData();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleVoid(reason: string) {
    if (!activeNgoId || !voidTarget) return;
    const id = voidTarget._id ?? voidTarget.id!;
    setVoiding(true);
    setError(null);
    try {
      await ngoApi.voidExpense(activeNgoId, id, reason || "Voided by NGO admin");
      setFeedback("Expense marked VOIDED.");
      setVoidTarget(null);
      await loadData();
    } catch (err) {
      setError(mapErrorToUserMessage(err));
    } finally {
      setVoiding(false);
    }
  }

  const columns: DataTableColumn<TenantExpenseDto>[] = [
    {
      key: "desc",
      header: "Expense",
      render: (e) => (
        <div>
          <p className="font-semibold text-ink-900 line-clamp-1">{e.description}</p>
          <p className="text-xs text-ink-500">
            {humanizeLabel(e.category)}
            {e.vendorName ? ` · ${e.vendorName}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (e) => (
        <span className="font-bold text-ink-900">
          {formatMinorCurrency(e.amountMinor, e.currency)}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      render: (e) => <span className="text-xs text-ink-600">{formatShortDate(e.expenseDate)}</span>,
    },
    {
      key: "verify",
      header: "Verification",
      render: (e) => <StatusBadge status={e.verificationStatus} />,
    },
    {
      key: "record",
      header: "Record",
      render: (e) => <StatusBadge status={e.recordStatus} showIcon={false} />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? "Close Form" : "Record Expense"}</span>
        </button>
      </div>

      {feedback && (
        <div role="status" className="rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-sm text-forest-900">
          {feedback}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-3xl border border-surface-line bg-white p-6 space-y-4"
        >
          <h3 className="text-lg font-bold text-ink-900">Log Campaign Expense</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              required
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              aria-label="Campaign"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              aria-label="Category"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {humanizeLabel(cat)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
              placeholder="Amount (INR) *"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              aria-label="Expense date"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Vendor name (optional)"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <input
              type="url"
              value={receiptUrl}
              onChange={(e) => setReceiptUrl(e.target.value)}
              placeholder="Receipt URL (optional, https://...)"
              className="rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
            <textarea
              required
              minLength={5}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Expense description *"
              className="sm:col-span-2 rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Save Expense</span>
            </button>
          </div>
        </form>
      )}

      <DataTable
        caption="NGO campaign expenses"
        columns={columns}
        data={expenses}
        keyExtractor={(e) => e._id ?? e.id!}
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        emptyTitle="No expenses recorded yet"
        emptyDescription="Record expenditures linked to your campaigns so moderators can verify financial transparency."
        renderActions={(e) =>
          e.recordStatus === "ACTIVE" ? (
            <button
              type="button"
              onClick={() => setVoidTarget(e)}
              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700"
            >
              Void
            </button>
          ) : null
        }
      />

      {voidTarget && (
        <ConfirmDecisionModal
          open={Boolean(voidTarget)}
          title="Void Expense Record"
          description="Voiding preserves the audit trail while excluding this expense from totals."
          actionLabel="Void Expense"
          tone="danger"
          showNotes
          requireNotes
          minNotesLength={5}
          notesLabel="Reason for voiding"
          isSubmitting={voiding}
          onConfirm={(notes) => void handleVoid(notes)}
          onClose={() => !voiding && setVoidTarget(null)}
        />
      )}
    </div>
  );
}
