# SOCIALSYNC – Campaign & Moderation Workflow

*(Canonical Mermaid source: [campaign-workflow.mmd](../diagrams/campaign-workflow.mmd))*

## Lifecycle Steps
1. **Create Draft:** Verified or newly registered NGO Admin submits `POST /api/v1/campaigns` → stored as `draft`.
2. **Submit for Review:** Verified NGO Admin submits `POST /api/v1/campaigns/:id/submit` → transitions to `pending_approval`; Moderator receives notification.
3. **Moderator Review:** Moderator inspects NGO verification status, campaign description, funding goal, and images via `GET /api/v1/moderation/campaigns/pending`.
4. **Decision:**
   - **Approve:** `PATCH /api/v1/moderation/campaigns/:id/approve` → `approved` (or `active` if `activateNow: true`); appends `moderationHistory[]`, logs `audit_logs`, notifies NGO.
   - **Reject:** `PATCH /api/v1/moderation/campaigns/:id/reject` (mandatory notes) → `rejected`; NGO edits and resubmits.
5. **Activation & Progress:** NGO activates (`approved -> active`), posts updates (`campaign_updates`), logs expenses (`campaign_expenses`), publishes consent-checked impact reports (`impact_reports`), and marks `completed` when finished.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_approval : NGO submits (verified)
    draft --> cancelled : NGO cancels
    pending_approval --> approved : Moderator approves
    pending_approval --> rejected : Moderator rejects (notes required)
    rejected --> draft : NGO revises
    rejected --> pending_approval : NGO resubmits
    approved --> active : NGO activates
    approved --> cancelled : NGO / Moderator cancels
    active --> completed : NGO completes
    active --> cancelled : NGO / Moderator cancels
    completed --> [*]
    cancelled --> [*]
```
