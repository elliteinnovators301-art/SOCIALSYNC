# SOCIALSYNC – Progress, Expense & Impact Reporting API

**Owner:** Member 2  
**Collections:** `campaign_updates`, `campaign_expenses`, `impact_reports`, `campaigns`, `donations`, `consent_records`, `audit_logs`

---

## 1. Campaign Progress Updates

### `POST /api/v1/campaigns/:id/updates`
- **Purpose:** Publish a progress update on an owned campaign.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ title, content, milestoneLabel?, mediaUrls[]?, consentRecordIds[]? }`
- **Validation:** If `mediaUrls` contains beneficiary photos, caller must link valid `ConsentRecord` IDs (`400 CONSENT_REQUIRED` if missing when marked identifiable).
- **Response (`201`):** Created update.

### `GET /api/v1/campaigns/:id/updates`
- **Purpose:** List paginated progress updates for a campaign.
- **Auth / Role:** Public (for approved/active/completed campaigns) / Owner / Moderator.

---

## 2. Campaign Expense Records

### `POST /api/v1/campaigns/:id/expenses`
- **Purpose:** Record an expense separate from donations and increment `campaigns.totalSpentMinor` atomically.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:**
  ```json
  {
    "category": "supplies",
    "description": "Purchased 200 thermal wool blankets",
    "vendorName": "Kerala Textile Co-op",
    "amountMinor": 4000000,
    "currency": "INR",
    "incurredDate": "2026-12-18T00:00:00.000Z",
    "receiptUrl": "/private/receipts/rcpt_001.pdf"
  }
  ```
- **Validation:** `amountMinor` positive integer; `currency` matches campaign currency.
- **Response (`201`):** Created expense record (`status: 'active'`).

### `GET /api/v1/campaigns/:id/expenses`
- **Purpose:** List expenses for a campaign.
- **Auth / Role:** Public (omits private `receiptUrl`!) / Owning `ngo_admin` & `moderator` (includes private `receiptUrl`).
- **Query Params:** `page`, `limit`, `category`, `status`.

### `PATCH /api/v1/campaigns/:id/expenses/:expenseId/void`
- **Purpose:** Soft-void an erroneous expense record (never hard-delete financial history) and decrement `campaigns.totalSpentMinor` atomically.
- **Auth / Role:** `ngo_admin` (owner) or `moderator`.
- **Body:** `{ "voidReason": "Entered duplicate vendor invoice" }`
- **Response (`200`):** Voided expense record + audit log created.

---

## 3. Impact Reports & Financial Transparency

### `GET /api/v1/campaigns/:id/impact-report`
- **Purpose:** Retrieve published impact report(s) plus live reconciled financials (`fundsReceivedMinor`, `fundsSpentMinor`, `remainingFundsMinor`).
- **Auth / Role:** Public (for published reports) / Owner / Moderator (includes drafts).
- **Response (`200`):**
  ```json
  {
    "success": true,
    "data": {
      "financialSummary": {
        "currency": "INR",
        "fundsReceivedMinor": 12500000,
        "fundsSpentMinor": 4000000,
        "remainingFundsMinor": 8500000,
        "reconciled": true
      },
      "reports": [ ... ]
    }
  }
  ```

### `POST /api/v1/campaigns/:id/impact-report`
- **Purpose:** Create (draft) or publish an impact report for an owned campaign.
- **Auth / Role:** `ngo_admin` (owner).
- **Body:** `{ title, reportingPeriodStart, reportingPeriodEnd, beneficiaryCount, beneficiarySummary, completedActivities[], outcomes, consentRecordIds[]?, publish: boolean }`
- **Validation:** Server computes `fundsReceivedMinor`, `fundsSpentMinor`, and `remainingFundsMinor` snapshots directly from verified DB records — **never trusts client-submitted totals**. Checks active `ConsentRecord` before publishing beneficiary stories/media.
- **Response (`201`):** Created impact report.

### `GET /api/v1/transparency/summary`
- **Purpose:** Platform-wide public transparency dashboard metrics (total raised, total spent, remaining funds, active campaigns, fulfilled requirements, verified volunteer hours — zero PII).
- **Auth / Role:** Public.
- **Response (`200`):** Aggregated metrics object grouped by currency where applicable.
