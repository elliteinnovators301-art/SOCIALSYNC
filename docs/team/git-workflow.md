# SOCIALSYNC – Git & GitHub Collaboration Workflow

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. Repository & Branching Strategy

Single monorepo: **`SOCIALSYNC`**

```text
main                       (protected – release-ready, reviewed builds only)
  └── develop              (integration branch – all feature PRs target develop)
        ├── feature/authentication    (Member 1)
        ├── feature/campaigns         (Member 2)
        ├── feature/donations         (Member 3)
        ├── feature/volunteers        (Member 4)
        └── feature/intelligence      (Member 5)
```

Optional short-lived sub-branches for focused PRs:
- `feature/<module>-<short-topic>` (e.g., `feature/donations-idempotency`)
- `fix/<module>-<issue-id>-<short-desc>` (e.g., `fix/volunteers-42-shift-race`)
- `docs/<topic>` (e.g., `docs/api-pagination-update`)
- `chore/<topic>` (e.g., `chore/eslint-setup`)

---

## 2. Branch Protection Rules

Configure in GitHub Settings → Branches:

- **`main`**:
  - No direct pushes (even for admins during normal workflow).
  - Pull request required with **at least 2 approvals** (including Member 1).
  - All status checks (typecheck, lint, tests, build) must pass.
  - Linear history or squash/merge-commit policy enforced consistently.
  - Up-to-date branch required before merge.
- **`develop`**:
  - No direct pushes.
  - Pull request required with **at least 1 peer approval** (Member 1 required if touching `models/`, `middleware/`, `config/`, or `docs/api/`).
  - Status checks must pass.

---

## 3. Conventional Commit Convention

Format: `<type>(<scope>): <imperative summary>`

Allowed types:
- `feat` – New feature or endpoint
- `fix` – Bug fix
- `docs` – Documentation or diagram update
- `refactor` – Code restructuring without behavior change
- `test` – Adding or updating tests
- `chore` – Build, tooling, dependencies, config
- `style` – Formatting only (no logic change)

Recommended scopes: `auth`, `users`, `campaigns`, `donations`, `volunteers`, `reports`, `requirements`, `resources`, `matching`, `shortages`, `moderation`, `consent`, `frontend`, `backend`, `docs`, `db`, `ci`.

Examples:
- `feat(donations): enforce idempotency key on sandbox checkout`
- `fix(volunteers): guard shift registration against overbooking`
- `docs(api): document shortage severity thresholds`

---

## 4. Issue Tracking & Pull Request Workflow

1. Create/claim a GitHub Issue with labels (`module:*`, `type:*`, `priority:*`).
2. Pull latest `develop`:
   ```powershell
   git checkout develop
   git pull origin develop
   git checkout -b feature/<module>-<topic>
   ```
3. Implement scoped changes adhering to `coding-standards.md` and API/DB contracts.
4. Run lint, typecheck, and relevant tests locally before pushing.
5. Push branch and open PR targeting **`develop`** using `.github/PULL_REQUEST_TEMPLATE.md`.
6. Address review comments with new commits (do not force-push over reviewed commits unless rebasing cleanly with notice).
7. Merge using **Squash and merge** (for small topic branches) or **Merge commit** (for long-running module integration into `develop`), then delete merged short-lived branches.

---

## 5. Conflict Resolution Protocol

1. Fetch and rebase/merge latest `develop` into your feature branch locally:
   ```powershell
   git fetch origin
   git merge origin/develop
   ```
2. Resolve conflicts carefully — **never** accept "ours" blindly for shared files (`app.ts`, `routes/index.ts`, `types/`, `package-lock.json`).
3. If conflict affects another member's module, resolve together with that member and verify both modules pass typecheck & tests.
4. If `package-lock.json` conflicts, regenerate cleanly via `npm install` after keeping the merged `package.json`.

---

## 6. Definition of Done (DoD)

A task or PR is **Done** only when:
- [ ] Matches the approved functional requirement (`FR-*`) and API/database contract.
- [ ] TypeScript compiles with zero errors (`strict: true`).
- [ ] ESLint/Prettier checks pass.
- [ ] Input validation and backend RBAC/ownership checks are implemented.
- [ ] No hardcoded secrets, `console.log` debug leftovers, or unapproved dependencies added.
- [ ] Unit/integration tests cover happy path + critical edge/failure cases.
- [ ] Corresponding documentation (`docs/api/`, `docs/database/`, Postman collection) updated if contract changed.
- [ ] Reviewed and approved by required reviewer(s).
