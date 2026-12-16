# Code Review — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md), [design.md](./design.md), [design-review.md](./design-review.md), [implementation-plan.md](./implementation-plan.md), [implementation.md](./implementation.md)

## Summary

The React/TypeScript + Node/Express implementation under `outputs/EPMCDMETST-68518/src/` is well-structured, clean, and conforms closely to [design.md](./design.md) and all confirmed requirements in [requirement-analysis.md](./requirement-analysis.md) and [clarifications.md](./clarifications.md).

Key design and security invariants were verified directly in code:
- **Server-side authorization (AC-11):** `actorContext.ts` resolves `X-User-Id` from the repository (`401` on missing/unknown), and `LeaveRequestService` enforces `actor.role === 'manager'` (`403 FORBIDDEN_ROLE`) and direct-report ownership (`employee.managerId === actor.id` -> `403 NOT_DIRECT_REPORT`) prior to comment-length and state checks, preventing status leakage across teams. Both list endpoints derive scope solely from `req.actor.id` (no IDOR query/path parameters).
- **`409 Conflict` guard & concurrency (AC-13):** Non-`Pending` rejection attempts (`Approved`, `Rejected`, `Cancelled`) are rejected inside `runExclusive` with `409 INVALID_STATE_TRANSITION` and `{ leaveRequestId, currentStatus }`.
- **Comment validation & normalization (AC-4, F-7):** `validateAndNormalizeComment` trims leading/trailing whitespace first, normalizes omitted/empty/whitespace-only values to `null`, and rejects trimmed strings `> 500` characters (`400 COMMENT_TOO_LONG`). `RejectLeaveDialog` mirrors this without silent HTML `maxLength` truncation.
- **Leave balance invariance (AC-5, F-6):** `ILeaveRepository` intentionally omits any `LeaveBalance` write method, and `seedData.ts` initializes `emp-1` Sick balance to `{ totalDays: 10, usedDays: 0, remainingDays: 10 }`.
- **Server-stamped audit fields (AC-12):** `rejectedBy` (`actor.id`) and `rejectedAt` (`clock.now().toISOString()`) are assigned exclusively by `LeaveRequestService`; client-supplied audit fields are ignored.
- **JSON store locking & copy-on-write (F-1):** `JsonFileLeaveRepository` acquires its promise-queue mutex strictly at `runExclusive` (no nested lock deadlock), serves reads from cloned snapshots, writes to a unique temp file (`store.json.<pid>.<uuid>.tmp`) with bounded Windows `EPERM`/`EBUSY` rename retry, unlinks temp files on failure, and commits `this.snapshot` only after rename succeeds.
- **Frontend persona-switch & stale-state handling (F-2, F-4, F-7):** `ManagerDashboard` resets `selectedRequest`, `submitError`, and `isSubmitting`, aborts in-flight fetches (`AbortController` + sequence guard) on `activeUser.id` change, disables `Reject` for non-`Pending` rows (AC-10), updates local row status immediately on `409` before refetching, closes and refreshes on `404`, and displays the confirmed toast copy `Leave request for <Employee Name> has been rejected.`.
- **XSS safety & secrets:** Manager comments render exclusively via React text interpolation (zero `dangerouslySetInnerHTML`/`innerHTML`), Express sets `X-Content-Type-Options: nosniff` and disables `x-powered-by`, and no secrets or `.env` references exist in code or logs.

**Finding counts:** `0 blocker` | `5 suggestion` | `1 nit`

## Findings

| Severity | Location | Issue | Recommendation |
|----------|----------|-------|----------------|
| **suggestion** | `outputs/EPMCDMETST-68518/src/leave_rejection/web/templates/manager_dashboard.html:1` (and 4 sibling files under `src/leave_rejection/`) | Five legacy prototype files (`app.css`, `app.js`, `base.html`, `manager_dashboard.html`, `employee_history.html`) are still present on disk, contradicting the confirmed Stage 2 decision in [clarifications.md](./clarifications.md) and Step 1 of [implementation-plan.md](./implementation-plan.md) to replace them ([implementation.md](./implementation.md) erroneously reported the folder was absent) `(story fact)`. | Delete the obsolete `outputs/EPMCDMETST-68518/src/leave_rejection/` directory before opening the final PR so dead prototype assets are not committed. |
| **suggestion** | `outputs/EPMCDMETST-68518/src/client/src/components/ManagerDashboard.tsx:101-155` | `handleConfirmReject` does not guard against a persona switch (`mgr-1` -> `mgr-2`) occurring while `POST /reject` is still in flight `(inferred)`. If the POST resolves or returns `409`/`404` after switching personas, the stale callback can fire `onNotify`, `setSubmitError`, or `loadPendingRequests(activeUser.id)` using the **previous** manager's ID, overwriting the new manager's table. | Track the current `activeUser.id` in a ref (e.g., `activeUserIdRef`) and exit early in `handleConfirmReject`'s `try`/`catch`/`finally` if `activeUserIdRef.current !== submittingManagerId`. |
| **suggestion** | `outputs/EPMCDMETST-68518/src/server/src/middleware/errorHandler.ts:27-49` | `app.ts:27` configures `express.json({ limit: '16kb' })`, which throws a `PayloadTooLargeError` (`type === 'entity.too.large'`, `status === 413`) on oversized bodies. Because `errorHandler` only checks `AppError` and `SyntaxError`, oversized payloads return `500 INTERNAL_ERROR` instead of `413` `(inferred)`. | Add an explicit check for `(err as { type?: string; status?: number })?.type === 'entity.too.large'` and respond with `413` and a structured `ApiErrorResponse`. |
| **suggestion** | `outputs/EPMCDMETST-68518/src/server/src/repositories/jsonFileLeave.repository.ts:135-153` | `updateLeaveRequest` assumes callers acquire the mutex via `runExclusive` (currently upheld by `LeaveRequestService:134`, satisfying F-1), but nothing in the type signature or runtime prevents a future caller from invoking `updateLeaveRequest` outside `runExclusive` `(inferred)`. | Document the `runExclusive` precondition on `ILeaveRepository.updateLeaveRequest` (or pass a scoped transaction handle `runExclusive(tx => ...)` if additional write paths are added later). |
| **suggestion** | `outputs/EPMCDMETST-68518/src/client/src/components/ManagerDashboard.tsx:74-83` and `outputs/EPMCDMETST-68518/src/client/src/components/EmployeeLeaveHistory.tsx:67-72` | Switching personas does not immediately clear `requests` / `history`, so the previous persona's data briefly remains rendered until the new fetch resolves `(inferred)`. | Call `setRequests([])` in `ManagerDashboard`'s `activeUser.id` effect and `setHistory(null)` in `EmployeeLeaveHistory`'s `activeUser.id` effect so the loading state displays cleanly on persona switch. |
| **nit** | `outputs/EPMCDMETST-68518/src/server/package.json:12,15` | Runtime uses `express@^4.21.2` while devDependencies installs `@types/express@^5.0.0`, which required `Array.isArray(rawId)` narrowing in `leaveRequest.routes.ts:27-28` `(inferred)`. | Align `@types/express` to `^4.17.21` to match Express 4's runtime typings. |

### Design-review findings (`F-1`–`F-9`) conformance

| Finding | Status | Verified Location |
|---------|--------|-------------------|
| **F-1** (Mutex deadlock, copy-on-write, unique temp, Windows rename retry) | **Addressed** | `server/src/repositories/jsonFileLeave.repository.ts:55-204`, `server/src/__tests__/jsonFileLeave.repository.test.ts:35-110` |
| **F-2** (Manager persona-switch dialog reset & stale-fetch abort) | **Addressed** | `client/src/components/ManagerDashboard.tsx:39-83`, `client/src/__tests__/ManagerDashboard.test.tsx:191-235` |
| **F-3** (`GET /api/employee/leave-history` strict `employee` role check) | **Addressed** | `server/src/services/leaveRequest.service.ts:201-208`, `server/src/__tests__/api.integration.test.ts:187-194` |
| **F-4** (`404` close+refresh and `409` immediate local row status update) | **Addressed** | `client/src/components/ManagerDashboard.tsx:117-144`, `client/src/__tests__/ManagerDashboard.test.tsx:119-189` |
| **F-5** (Empty body -> `{}` and non-plain-object JSON `[]` -> `400`) | **Addressed** | `server/src/routes/leaveRequest.routes.ts:5-16`, `server/src/__tests__/api.integration.test.ts:89-116` |
| **F-6** (`emp-1` Sick balance `{ totalDays: 10, usedDays: 0, remainingDays: 10 }`) | **Addressed** | `server/src/repositories/seedData.ts:50-52`, `server/src/__tests__/jsonFileLeave.repository.test.ts:20-29` |
| **F-7** (Stage 3 confirmed trim-before-500-cap, exact toast copy, Pending-only dashboard) | **Addressed** | `server/src/services/comment.validation.ts:24-39`, `server/src/services/leaveRequest.service.ts:180`, `client/src/components/RejectLeaveDialog.tsx:38-39` |
| **F-8** (Deterministic `createdAt` desc, `id` asc sorting) | **Addressed** | `server/src/services/leaveRequest.service.ts:31-38`, `server/src/__tests__/leaveRequest.service.test.ts:18-27,143-144` |
| **F-9** (`.gitignore` for `store.json` & `*.tmp`; Vite `/api` proxy) | **Addressed** | `src/.gitignore:1-8`, `client/vite.config.ts:8-13` |

## Test coverage

As recorded in [implementation.md](./implementation.md) and verified by inspecting all 8 test files (39 tests total across server and client):

- **Backend unit & repository tests (19 tests):**
  - `comment.validation.test.ts` (5): `undefined`/`null`/`""`/whitespace-only -> `null`, trim behavior, exact 500 chars (including surrounding whitespace), 501 chars -> `400 COMMENT_TOO_LONG`, non-string types -> `400 INVALID_COMMENT_TYPE`.
  - `leaveRequest.service.test.ts` (9): deterministic pending direct-report listing, happy-path rejection with trimmed comment + exact toast + audit metadata + balance invariance, whitespace/omitted comment -> `null`, `403 FORBIDDEN_ROLE`, `403 NOT_DIRECT_REPORT`, `404`, `409` for `Approved`/`Rejected`/`Cancelled`, `> 500` comment, and employee history with corrected `emp-1` Sick balance + `403` for managers.
  - `jsonFileLeave.repository.test.ts` (5): `ENOENT` auto-seed, persistence across reload inside `runExclusive` (no deadlock, no stray `.tmp`), Windows `EPERM`/`EBUSY` rename retry, copy-on-write resilience on `ENOSPC` failure, and fail-fast on corrupt JSON.
- **Backend API integration tests (9 tests):**
  - `api.integration.test.ts`: `/api/health` (`nosniff`), `/api/users`, `401` missing/unknown `X-User-Id`, manager pending queue + invalid status filter, happy path + empty body without `Content-Type` + balance invariance, `400` malformed JSON / `[]` / non-string / `> 500`, `403`/`404`/`409`, `Promise.all` concurrent double-reject (`[200, 409]`), and employee history end-to-end.
- **Frontend component tests (11 tests):**
  - `RejectLeaveDialog.test.tsx` (4): optional empty comment, trim-before-500 validation without truncation, `Cancel`/`Escape`/backdrop dismissal with zero confirms, and double-submit button disabling.
  - `ManagerDashboard.test.tsx` (5): enabled/disabled `Reject` per status (AC-1, AC-10), `200 OK` row removal + exact toast, `409` immediate local status disable + refetch (F-4), `404` close + refetch (F-4), and persona-switch dialog reset + stale-fetch discard (F-2).
  - `EmployeeLeaveHistory.test.tsx` (1): balances, `Rejected` status, audit metadata, `"No comment provided"` for `null`, and literal rendering of `<script>alert("xss")</script>` with zero `<script>` elements.
  - `App.test.tsx` (1): default Manager Dashboard and role switcher transition to Employee Leave History.
- **Coverage gap noted `(inferred)`:** No automated test currently exercises switching personas mid-POST (see Suggestion #2) or the `16kb` payload limit (see Suggestion #3); live browser end-to-end walkthrough (`CP-7`) remains to be executed in the `verification` stage.

## Required fixes

None — there are **0 blockers**.

## Suggestions

1. Remove the 5 leftover legacy prototype files under `outputs/EPMCDMETST-68518/src/leave_rejection/` prior to PR creation to honor the confirmed Stage 2 replacement decision.
2. Add a persona-ID ref guard in `ManagerDashboard.tsx:handleConfirmReject` so an in-flight `POST /reject` cannot update state or trigger a refetch for the wrong manager after a rapid persona switch.
3. Map `body-parser`'s `entity.too.large` error to HTTP `413` in `server/src/middleware/errorHandler.ts` instead of falling through to `500 INTERNAL_ERROR`.
4. Document the `runExclusive` precondition on `ILeaveRepository.updateLeaveRequest` (or introduce a scoped transaction handle if write paths expand).
5. Clear `requests` / `history` immediately when `activeUser.id` changes in `ManagerDashboard.tsx` and `EmployeeLeaveHistory.tsx` to avoid briefly showing the previous persona's data.
6. *(Nit)* Align `@types/express` in `server/package.json` with Express 4 (`^4.17.21`).

## Recommendation

**`approve-with-suggestions`**

All 13 acceptance criteria (`AC-1`–`AC-13`), security invariants, and design-review findings (`F-1`–`F-9`) are properly implemented and covered by automated tests, with **0 blockers**. The implementation is ready to proceed to the `verification` stage (and deleting the leftover `src/leave_rejection/` directory is recommended before final PR creation).
