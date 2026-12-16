# Verification — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [design.md](./design.md), [implementation-plan.md](./implementation-plan.md), [implementation.md](./implementation.md), [code-review.md](./code-review.md)

## Summary

Verified the **Manager Dashboard - Rejecting Leave Request** (`EPMCDMETST-68518`) React/TypeScript + Node/Express implementation under `outputs/EPMCDMETST-68518/src/` through:

1. **Automated build & test execution:** `npm run build` (server `tsc` + client `tsc --noEmit && vite build`) and `npm test` (**8/8 test files, 39/39 tests passing** — 28 server, 11 client).
2. **Seed data reset:** `npm run reset-data` recreated the deterministic JSON store (`server/data/store.json`).
3. **Live end-to-end browser walkthrough (Playwright against `npm run dev`):** Exercised Manager Dashboard (`Alice Chen` and `Bob Patel`), rejection dialog opening/cancellation, 501-character client validation, rejection with surrounding-whitespace comment, rejection with whitespace-only comment (`null`), exact confirmed success toast, Employee Leave History (`Carol Davis` and `David Kim`) with balance invariance and audit metadata, and live `409 Conflict` recovery on a stale row (`Eva Martinez` / `lr-201`).
4. **Live HTTP API verification:** Tested `401`, `403` (non-direct-report, employee role, manager calling employee history), `400` (>500 chars), and `409` (`Approved`, `Rejected`, `Cancelled`) against `http://localhost:3001`, recorded in [../evidence/api-checks.log](../evidence/api-checks.log).

**Acceptance criteria results:** **13 pass**, **0 fail**, **0 not verified** (`AC-1`–`AC-13`).  
**Functional defects found:** **0** against confirmed acceptance criteria (`0` blockers from [code-review.md](./code-review.md); 3 of the 5 non-blocking code-review suggestions were independently confirmed during verification).

## Traceability

| AC ID | Criterion | Evidence | Status |
|-------|-----------|----------|--------|
| **AC-1** | A `Reject` button is displayed for each `Pending` leave request belonging to the active manager's direct reports on the Manager Dashboard. | Automated: `client/src/__tests__/ManagerDashboard.test.tsx` (`renders enabled Reject for Pending rows`), `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts`. Live Playwright: `Alice Chen` saw only her 2 direct reports' `Pending` requests (`David Kim` `lr-102`, `Carol Davis` `lr-101`), each with an enabled `Reject` button; `Bob Patel` saw only `Eva Martinez` (`lr-201`). | **Pass** |
| **AC-2** | Clicking `Reject` opens a comment dialog where entering a comment is optional. | Automated: `client/src/__tests__/RejectLeaveDialog.test.tsx` (`optional empty comment`). Live Playwright: clicking `Reject` for `Carol Davis` and `David Kim` opened `dialog "Reject Leave Request"` with optional textarea (`Reason for rejection (optional)`) and enabled `Confirm Reject` with empty/whitespace input. | **Pass** |
| **AC-3** | Confirming rejection (with or without a comment) updates the leave request status from `Pending` to `Rejected`. | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts`, `server/src/__tests__/jsonFileLeave.repository.test.ts`. Live Playwright: confirming `lr-101` (with comment) and `lr-102` (whitespace-only) transitioned both to `Rejected`, verified in Employee Leave History. | **Pass** |
| **AC-4** | If a manager comment is provided (up to 500 characters after trim), it is persisted trimmed; omitted or whitespace-only is stored as `null`; >500 chars is prevented/rejected. | Automated: `server/src/__tests__/comment.validation.test.ts` (5 tests), `server/src/__tests__/api.integration.test.ts`, `client/src/__tests__/RejectLeaveDialog.test.tsx`. Live Playwright & API: typing 501 chars showed `501 / 500`, inline alert, and disabled `Confirm Reject`; `POST /reject` with 501 chars returned `400` ([../evidence/api-checks.log](../evidence/api-checks.log) check #8); `"   Year-end release coverage required.   "` persisted trimmed as `"Year-end release coverage required."`; `"     "` on `lr-102` persisted as `null` (`"No comment provided"`). | **Pass** |
| **AC-5** | Rejecting a leave request leaves the employee's leave balance untouched (balance is deducted only on approval). | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts`, `server/src/__tests__/jsonFileLeave.repository.test.ts` (`emp-1` Sick `{ totalDays: 10, usedDays: 0, remainingDays: 10 }`). Live Playwright: after rejecting `lr-101` (3 Annual days), `Carol Davis` Annual balance remained `16 days remaining (Used: 4 / Total: 20)` and Sick remained `10 days remaining (Used: 0 / Total: 10)`; after rejecting `lr-102` (1 Personal day), `David Kim` Personal balance remained `5 days remaining (Used: 0 / Total: 5)`. | **Pass** |
| **AC-6** | Upon successful rejection, the leave request is removed from the manager's pending requests list. | Automated: `client/src/__tests__/ManagerDashboard.test.tsx` (`removes rejected row and emits exact confirmed toast on 200 OK`). Live Playwright: `Carol Davis` (`lr-101`) and `David Kim` (`lr-102`) rows were removed immediately from `Alice Chen`'s pending table upon confirmation. | **Pass** |
| **AC-7** | A success confirmation message (`Leave request for <Employee Name> has been rejected.`) is displayed to the manager after the request is rejected. | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `client/src/__tests__/ManagerDashboard.test.tsx`. Live Playwright: `role="status"` toast displayed exact confirmed copy `Leave request for Carol Davis has been rejected.`. | **Pass** |
| **AC-8** | The employee can view the `Rejected` status and the manager's comment (if provided) in the minimal Employee Leave History view. | Automated: `client/src/__tests__/EmployeeLeaveHistory.test.tsx` (including XSS-safe plain-text rendering of `<script>`), `server/src/__tests__/api.integration.test.ts`. Live Playwright: switching to `Carol Davis` displayed `lr-101` with `Rejected` badge and `"Year-end release coverage required."`; switching to `David Kim` displayed `lr-102` with `Rejected` badge and `"No comment provided"`. | **Pass** |
| **AC-9** | Cancelling or dismissing the comment dialog closes the dialog without changing the leave request status or removing it from the pending list. | Automated: `client/src/__tests__/RejectLeaveDialog.test.tsx` (`Cancel`, `Escape`, backdrop click invoke `onCancel` with zero confirms). Live Playwright: opening `Reject` for `Carol Davis`, entering 501 chars, and clicking `Cancel` closed the dialog and left `Carol Davis`'s `Pending` row intact. | **Pass** |
| **AC-10** | When a leave request's state is stale (no longer `Pending`), the `Reject` button is disabled in the UI. | Automated: `client/src/__tests__/ManagerDashboard.test.tsx` (verifies `Reject` is disabled for non-`Pending` rows and immediately disabled on `409 Conflict` local status fallback before refetch completes). | **Pass** |
| **AC-11** | Managers can only reject leave requests from their direct reports; non-manager users and managers of other teams cannot reject those requests; a user/role switcher simulates roles. | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts`, `client/src/__tests__/App.test.tsx`. Live Playwright & API: `UserRoleSwitcher` switched across `Alice Chen`, `Bob Patel`, `Carol Davis`, and `David Kim`; direct API calls `mgr-1 -> lr-201` and `emp-1 -> lr-201` returned `403`, missing `X-User-Id` returned `401`, and `mgr-1 -> /api/employee/leave-history` returned `403` ([../evidence/api-checks.log](../evidence/api-checks.log) checks #1–#4). | **Pass** |
| **AC-12** | On rejection, the system records `rejectedBy` (acting manager identifier) and `rejectedAt` (timestamp) on the leave request. | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts`, `client/src/__tests__/EmployeeLeaveHistory.test.tsx`. Live Playwright: Employee Leave History displayed `By: Alice Chen` and formatted timestamp (`12/16/2026, 3:43:50 PM` for `lr-101`; `12/16/2026, 3:44:09 PM` for `lr-102`). | **Pass** |
| **AC-13** | Server-side rejection endpoint guards against invalid state transitions (non-`Pending` requests) with `409 Conflict` without corrupting state or balance, and UI refreshes on `409`. | Automated: `server/src/__tests__/leaveRequest.service.test.ts`, `server/src/__tests__/api.integration.test.ts` (including concurrent `Promise.all` double-reject `[200, 409]`), `client/src/__tests__/ManagerDashboard.test.tsx`. Live Playwright & API: `POST /reject` on `Approved` (`lr-103`), `Rejected` (`lr-104`), and `Cancelled` (`lr-105`) returned `409` ([../evidence/api-checks.log](../evidence/api-checks.log) checks #5–#7); rejecting `lr-201` via API while open in `Bob Patel`'s browser and then confirming in UI produced `role="status"` warning `"This leave request is no longer pending (status: Rejected). Pending list refreshed."`, closed the dialog, and refreshed the table to empty state. | **Pass** |

## Checks executed

All commands were executed inside `outputs/EPMCDMETST-68518/src/`:

| Check | Command / Method | Exit Code / Outcome | Details |
|-------|------------------|---------------------|---------|
| Production build | `npm run build` | `0` (Pass) | `@leave-rejection/server` (`tsc`) and `@leave-rejection/client` (`tsc --noEmit && vite build`, 35 modules, `dist/assets/index-CiHgeq69.js` 157.83 kB) compiled with 0 errors. |
| Automated test suite | `npm test` | `0` (Pass) | **Server:** 4/4 files, **28/28 tests passed** (`comment.validation.test.ts` 5, `leaveRequest.service.test.ts` 9, `jsonFileLeave.repository.test.ts` 5, `api.integration.test.ts` 9). **Client:** 4/4 files, **11/11 tests passed** (`EmployeeLeaveHistory.test.tsx` 1, `App.test.tsx` 1, `RejectLeaveDialog.test.tsx` 4, `ManagerDashboard.test.tsx` 5). **Total: 8/8 files, 39/39 tests passed.** |
| Seed data reset | `npm run reset-data` | `0` (Pass) | Recreated deterministic `server/data/store.json` before and after live testing. |
| Live browser walkthrough | `npm run dev` + Playwright MCP (`http://localhost:5173/`) | Pass | Verified `AC-1`–`AC-9`, `AC-11`–`AC-13` live across manager (`Alice Chen`, `Bob Patel`) and employee (`Carol Davis`, `David Kim`) personas; zero uncaught JS errors (only expected `favicon.ico` 404 and intentional `409` network log during stale-row test). Background process tree terminated cleanly after verification. |
| Live HTTP API checks | `Invoke-WebRequest` against `http://localhost:3001` | Pass | Verified `401` missing header, `403` non-direct-report / employee role / manager-on-history, `400` >500-char comment, and `409` on `Approved`/`Rejected`/`Cancelled` requests. Recorded in [../evidence/api-checks.log](../evidence/api-checks.log). |

## Code-review findings & suggestions status

From [code-review.md](./code-review.md): **0 blockers**, **5 suggestions**, **1 nit**. Verification status of each item (application code was not modified during verification per stage rules):

| Item | Severity | Verification Status | Observed Evidence |
|------|----------|---------------------|-------------------|
| **Suggestion #1:** Remove 5 leftover legacy files under `outputs/EPMCDMETST-68518/src/leave_rejection/` | suggestion | **Confirmed open** `(story fact)` | `Glob` confirmed `app.css`, `app.js`, `base.html`, `employee_history.html`, and `manager_dashboard.html` are still present under `outputs/EPMCDMETST-68518/src/leave_rejection/`. Recommend deleting before PR creation to match the confirmed Stage 2 replacement decision in [clarifications.md](./clarifications.md). |
| **Suggestion #2:** Guard `ManagerDashboard.tsx:handleConfirmReject` against persona switch mid-POST | suggestion | **Open (not modified)** `(inferred)` | Code unchanged; low-probability race during slow network POST + immediate persona switch. |
| **Suggestion #3:** Map >16kb JSON `entity.too.large` error to HTTP `413` instead of `500` in `errorHandler.ts` | suggestion | **Confirmed live** `(inferred)` | Check #9 in [../evidence/api-checks.log](../evidence/api-checks.log) sent a ~20 KB JSON body and received HTTP `500` instead of `413`. Non-blocking for AC-4 (501-char comments return `400`). |
| **Suggestion #4:** Document `runExclusive` precondition on `ILeaveRepository.updateLeaveRequest` | suggestion | **Open (not modified)** `(inferred)` | Maintainability/documentation improvement; current caller (`LeaveRequestService`) upholds the invariant. |
| **Suggestion #5:** Clear `requests` / `history` immediately on persona switch in `ManagerDashboard` / `EmployeeLeaveHistory` | suggestion | **Confirmed live** `(inferred)` | During live Playwright switch from `Carol Davis` to `David Kim`, Carol's rows briefly remained visible while the `Refresh` button was disabled during the fetch, then updated cleanly to David's history. |
| **Nit #1:** Align `@types/express@^5.0.0` with `express@^4.21.2` in `server/package.json` | nit | **Open (not modified)** `(inferred)` | `npm run build` and `npm test` pass cleanly with existing type narrowing. |

## Defects found

- **Functional defects against `AC-1`–`AC-13`:** **None.**
- **Minor non-blocking observations `(inferred)`:**
  1. Browser console logged a `404` for `/favicon.ico` in Vite dev mode (cosmetic; no impact on functionality).
  2. Code-review Suggestions #1 (legacy `src/leave_rejection/` files still on disk), #3 (>16 KB JSON body returns `500` rather than `413`), and #5 (brief previous-persona data flash during persona switch) remain open as documented above.

## Gaps / residual risks

- **AC-10 live UI observation:** Because the confirmed Manager Dashboard fetches `Pending` requests only, a non-`Pending` row with a disabled `Reject` button is only transiently rendered between receiving a `409 Conflict` and the subsequent refetch completing; AC-10 is therefore proven by the automated React component test (`ManagerDashboard.test.tsx`) rather than a static live screenshot `(inferred)`.
- **Simulated authentication:** Identity relies on the `X-User-Id` header via `UserRoleSwitcher` per confirmed scope; real SSO/OAuth/session authentication would be required before production deployment `(confirmed)`.
- **Single-process JSON store:** `JsonFileLeaveRepository` uses an in-process mutex suitable for local single-instance execution; multi-instance deployment would require a database `(inferred)`.

## Recommendation (pass/fail)

**Pass**

All 13 acceptance criteria (`AC-1`–`AC-13`) are verified **Pass** (0 fail, 0 not verified), `npm run build` and `npm test` (39/39 tests) succeed with 0 errors, live browser and HTTP API walkthroughs confirmed end-to-end behavior with 0 functional defects, and there are 0 code-review blockers. The story is ready to proceed to PR creation (recommended: remove the leftover `outputs/EPMCDMETST-68518/src/leave_rejection/` directory before opening the PR).
