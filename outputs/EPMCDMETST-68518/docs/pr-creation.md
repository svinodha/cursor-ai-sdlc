# PR Creation — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md), [design.md](./design.md), [design-review.md](./design-review.md), [implementation-plan.md](./implementation-plan.md), [implementation.md](./implementation.md), [code-review.md](./code-review.md), [verification.md](./verification.md)

## Branch & Scope

- **Head branch:** `feature/EPMCDMETST-68518-manager-dashboard-rejecting-leave-request`
- **Base branch:** `main`
- **Deliverable workspace:** `outputs/EPMCDMETST-68518/`
  - Stage Markdown artifacts: `outputs/EPMCDMETST-68518/docs/`
  - Verification evidence logs: `outputs/EPMCDMETST-68518/evidence/`
  - Application code (React 18 + TypeScript Vite client, Node.js + Express + TypeScript server): `outputs/EPMCDMETST-68518/src/`
- **Mode:** Draft-only — no commit, push, or PR creation was executed by the pipeline agent. A human should review, push, and open the draft PR using the commands below.

## Draft PR Title

```text
EPMCDMETST-68518: Implement Manager Dashboard leave request rejection flow
```

## Draft PR Body

```markdown
## Summary
- Enables managers to reject pending direct-report leave requests with an optional comment (up to 500 characters after trimming) so employees understand why their request was not approved, without deducting leave balances.
- Implements the confirmed **React 18 + TypeScript (Vite)** frontend and **Node.js + Express + TypeScript** backend with a locked copy-on-write JSON store under `outputs/EPMCDMETST-68518/src/`.
- Enforces server-side role and direct-report authorization (`401`/`403`), `409 Conflict` state-transition guards with UI stale-row recovery, server-stamped `rejectedBy`/`rejectedAt` audit metadata, and XSS-safe plain-text comment rendering in Employee Leave History.
- All stage Markdown artifacts live under `outputs/EPMCDMETST-68518/docs/` and all application code lives under `outputs/EPMCDMETST-68518/src/`.

## Jira
- [EPMCDMETST-68518](https://jiraeu.epam.com/browse/EPMCDMETST-68518) — Manager Dashboard - Rejecting Leave Request

## Artifacts
- [jira-story.md](outputs/EPMCDMETST-68518/docs/jira-story.md)
- [requirement-analysis.md](outputs/EPMCDMETST-68518/docs/requirement-analysis.md)
- [clarifications.md](outputs/EPMCDMETST-68518/docs/clarifications.md)
- [architecture.md](outputs/EPMCDMETST-68518/docs/architecture.md)
- [design.md](outputs/EPMCDMETST-68518/docs/design.md)
- [design-review.md](outputs/EPMCDMETST-68518/docs/design-review.md)
- [implementation-plan.md](outputs/EPMCDMETST-68518/docs/implementation-plan.md)
- [implementation.md](outputs/EPMCDMETST-68518/docs/implementation.md)
- [code-review.md](outputs/EPMCDMETST-68518/docs/code-review.md)
- [verification.md](outputs/EPMCDMETST-68518/docs/verification.md)
- [api-checks.log](outputs/EPMCDMETST-68518/evidence/api-checks.log)

## Acceptance Criteria Status (13 / 13 Pass)
- [x] **AC-1:** `Reject` button displays for each `Pending` leave request belonging to the active manager's direct reports.
- [x] **AC-2:** Clicking `Reject` opens an accessible comment dialog where entering a comment is optional.
- [x] **AC-3:** Confirming rejection (with or without a comment) updates status from `Pending` to `Rejected`.
- [x] **AC-4:** Comments are trimmed before the 500-char cap; omitted/whitespace-only stored as `null`; `> 500` chars rejected (`400`).
- [x] **AC-5:** Employee leave balances are not deducted on rejection.
- [x] **AC-6:** Rejected request is removed from the manager's pending list.
- [x] **AC-7:** Success toast displays `Leave request for <Employee Name> has been rejected.`.
- [x] **AC-8:** Employee Leave History displays `Rejected` status and manager comment (or `"No comment provided"`).
- [x] **AC-9:** Cancelling/dismissing the dialog leaves status and pending list unchanged.
- [x] **AC-10:** `Reject` button is disabled for non-`Pending` / stale rows in the UI.
- [x] **AC-11:** Server-side role & direct-report authorization (`401`/`403`) with simulated `UserRoleSwitcher`.
- [x] **AC-12:** Server records `rejectedBy` and `rejectedAt` audit fields on rejection.
- [x] **AC-13:** Server guards non-`Pending` transitions with `409 Conflict` and UI refreshes on `409`.

## Test Plan & Results
All commands were executed inside `outputs/EPMCDMETST-68518/src/`:
- [x] `npm run build` — exit `0` (server `tsc` + client `tsc --noEmit && vite build`, 0 errors).
- [x] `npm test` — exit `0` (**8/8 test files, 39/39 tests passing**: 28 server unit/repository/API integration tests, 11 client React component tests).
- [x] `npm run reset-data` — exit `0` (recreated deterministic `server/data/store.json`).
- [x] Live browser E2E walkthrough (`npm run dev` + Playwright at `http://localhost:5173/`) — passed across manager (`Alice Chen`, `Bob Patel`) and employee (`Carol Davis`, `David Kim`) personas, including live `409 Conflict` recovery.
- [x] Live HTTP API checks against `http://localhost:3001` — verified `401`, `403`, `400`, and `409` responses (recorded in `outputs/EPMCDMETST-68518/evidence/api-checks.log`).

## How to Run Locally
From `outputs/EPMCDMETST-68518/src/`:
```bash
npm install
npm run reset-data
npm run dev
```
- Backend API: `http://localhost:3001`
- Frontend SPA: `http://localhost:5173` (proxies `/api` to `http://localhost:3001`)

## Discrepancy to Resolve Before Merge
- **Legacy `src/leave_rejection/` documentation mismatch:** `code-review.md` and `verification.md` report that 5 legacy prototype files still exist under `outputs/EPMCDMETST-68518/src/leave_rejection/`, whereas those files do **not** exist on disk at the time of PR drafting (consistent with `implementation.md`). Confirm `git status` is clean of any `src/leave_rejection/` files and reconcile the note in `code-review.md` / `verification.md` if needed before merging.

## Non-Blocking Follow-Ups
- **Oversized JSON body (`500` vs `413`):** Map `body-parser`'s `entity.too.large` error (>16 KB) to HTTP `413` instead of `500 INTERNAL_ERROR` in `server/src/middleware/errorHandler.ts`.
- **Brief stale rows on persona switch:** Clear `requests` / `history` immediately when `activeUser.id` changes in `ManagerDashboard.tsx` and `EmployeeLeaveHistory.tsx`.
- **Favicon 404:** Add a favicon under `client/public/` to eliminate the cosmetic `/favicon.ico` 404 in Vite dev mode.
- **Persona-switch guard during in-flight POST:** Track `activeUser.id` in a ref inside `ManagerDashboard.tsx:handleConfirmReject` so a rapid persona switch mid-POST cannot update state for the wrong manager.
- **Repository locking contract:** Document the `runExclusive` precondition on `ILeaveRepository.updateLeaveRequest` (or introduce a scoped transaction handle if write paths expand).
- **Typings nit:** Align `@types/express` in `server/package.json` to `^4.17.21` to match `express@^4.21.2`.
```

## Commands for Human to Run

1. Verify branch and working tree status (and commit any uncommitted story workspace changes if not yet committed):

```bash
git status
```

2. Push the story branch to `origin`:

```bash
git push -u origin feature/EPMCDMETST-68518-manager-dashboard-rejecting-leave-request
```

3. Open the draft pull request against `main`:

```bash
gh pr create --draft \
  --base main \
  --head feature/EPMCDMETST-68518-manager-dashboard-rejecting-leave-request \
  --title "EPMCDMETST-68518: Implement Manager Dashboard leave request rejection flow" \
  --body-file outputs/EPMCDMETST-68518/docs/pr-creation.md
```

*(Note: `--body-file` above passes the full `pr-creation.md`; alternatively, copy the `## Draft PR Body` section into `--body` or the GitHub PR form for a cleaner PR description.)*
