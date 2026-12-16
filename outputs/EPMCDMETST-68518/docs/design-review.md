# Design Review — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md), [design.md](./design.md)

## Summary

The technical design in [design.md](./design.md) cleanly translates [architecture.md](./architecture.md) into an implementable React/TypeScript + Node/Express solution that covers all 13 acceptance criteria (`AC-1`–`AC-13`) and honors every confirmed decision in [clarifications.md](./clarifications.md) `(confirmed)`. Server-side direct-report authorization, comment validation (500-char cap after trim, whitespace-only stored as `null`), structural leave balance invariance (no balance mutation method on `ILeaveRepository`), `409 Conflict` state guards, server-stamped audit fields (`rejectedBy`, `rejectedAt`), XSS-safe React rendering, and testability via dependency-injected `createApp({ repository, clock })` are all well specified.

No **blocker** defects were found. However, **2 major** issues (a potential mutex deadlock and Windows/crash-consistency hazard in `JsonFileLeaveRepository`, and missing dialog reset / stale-fetch cancellation when switching between manager personas in `ManagerDashboard`) plus **5 minor** spec inconsistencies and **2 nits** should be resolved in the implementation plan before coding begins.

**Finding counts:** `0 blocker` | `2 major` | `5 minor` | `2 nit`

---

## Findings

| ID | Severity | Issue | Recommendation |
|----|----------|-------|----------------|
| F-1 | **major** | **Potential mutex deadlock, memory/disk divergence, and Windows rename hazard in `JsonFileLeaveRepository`** (`design.md` — Module design & Edge cases): `LeaveRequestService` executes rejections inside `repository.runExclusive(...)` and calls `repository.updateLeaveRequest(...)` within that callback. If both `runExclusive` and `updateLeaveRequest` acquire the same non-reentrant promise-queue mutex, every rejection will deadlock. Additionally, mutating an in-memory cache before disk flush succeeds leaves memory diverged from `store.json` on I/O failure, and renaming a fixed `store.json.tmp` onto `store.json` on Windows (`win32`) can intermittently fail with `EPERM`/`EBUSY` if a concurrent read or indexer holds a handle `(inferred)`. | Keep locking strictly at the `runExclusive` boundary (or pass a scoped transaction handle `runExclusive(tx => ...)` so `updateLeaveRequest` does not re-acquire the mutex). Use copy-on-write (serialize and persist to a unique temp file like `store.json.<pid>.<uuid>.tmp` and rename **before** updating the in-memory snapshot), serve reads from the in-memory snapshot, and add a bounded retry on Windows `EPERM`/`EBUSY` rename errors. |
| F-2 | **major** | **Missing dialog reset and stale-fetch cancellation on manager persona switch** (`design.md` — Frontend component breakdown): Switching from `mgr-1` to `mgr-2` in `UserRoleSwitcher` keeps `ManagerDashboard` mounted because both have `role === 'manager'`. The design does not specify closing an open `RejectLeaveDialog` (`selectedRequest`), clearing `submitError`, or aborting/ignoring in-flight `GET /api/manager/leave-requests` responses when `activeUser.id` changes. A stale dialog could remain open for the previous manager's direct report, or a slow fetch for `mgr-1` could overwrite `mgr-2`'s list `(inferred)`. | In `ManagerDashboard`'s effect keyed on `activeUser.id`, immediately reset `selectedRequest = null` and `submitError = null`, and use an `AbortController` (or request sequence guard) so out-of-order responses from a previous persona are discarded. |
| F-3 | **minor** | **Internal contradiction on `GET /api/employee/leave-history` role enforcement** (`design.md` — HTTP endpoints table vs Error Responses): The endpoints summary table lists `Required Role` as `employee (or any actor for own records)`, whereas the endpoint's Error Responses section and the HTTP error mapping table specify `403 Forbidden (FORBIDDEN_ROLE)` when called by a non-`employee` actor. | Align the HTTP endpoints summary table to `employee` so role partitioning is unambiguous across the spec and integration tests. |
| F-4 | **minor** | **Contradiction on `404` UI handling and `409` local stale-state fallback** (`design.md` — Frontend state diagram vs HTTP error mapping table): The HTTP error mapping table says `404 LEAVE_REQUEST_NOT_FOUND` closes the dialog and refreshes the pending list, while the state diagram groups `404` with `400/403/500/Net` (keeping the dialog and row intact). Also, on `409 Conflict`, if the follow-up list refetch is slow or fails, the row's `Reject` button could remain enabled unless its local status is updated immediately `(inferred)`. | Follow the HTTP error mapping table for `404` (close dialog, notify, refresh). On `409 Conflict`, immediately mark the row's local `status` using `error.details.currentStatus` (disabling `Reject` per AC-10) before/while refetching the pending list. |
| F-5 | **minor** | **Non-plain-object JSON and empty-body handling on `POST /api/leave-requests/:id/reject`** (`design.md` — APIs and interfaces): Express's `express.json()` (even with default `strict: true`) accepts JSON arrays (`[]`) as valid JSON; `req.body.comment` would evaluate to `undefined` and silently succeed instead of returning `400`. Also, empty bodies without `Content-Type: application/json` can leave `req.body === undefined` `(inferred)`. | Explicitly normalize `req.body === undefined` to `{}` (preserving empty-body support) and reject non-plain-object payloads (`req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)`) with `400` (`INVALID_JSON` / `INVALID_REQUEST_BODY`). |
| F-6 | **minor** | **Example payload contradicts seed balance invariant for `emp-1` Sick leave** (`design.md` — `GET /api/employee/leave-history` example vs Deterministic seed dataset): Seed rules state `usedDays` reflects seeded `Approved` requests only, and `emp-1` (Carol Davis) has only a `Rejected` Sick request (`lr-104`) with no `Approved` Sick request, yet the example JSON shows `Sick: { totalDays: 10, usedDays: 1, remainingDays: 9 }`. | Correct the `emp-1` Sick balance example to `{ totalDays: 10, usedDays: 0, remainingDays: 10 }` (matching AC-5 and `seedData.ts`) so implementers do not copy an inconsistent fixture. |
| F-7 | **minor** | **Stale `(assumption — pending answer)` labels and `Open questions` section** (`design.md` — Key design choices & Open questions): Comment trimming before the 500-char cap, success toast copy (`Leave request for <Employee Name> has been rejected.`), and Pending-only Manager Dashboard are still marked `(assumption — pending answer)`, even though all three were confirmed at the Stage 3 approval gate in [clarifications.md](./clarifications.md). | Treat all three as `(confirmed)` in the implementation plan and verify `ManagerDashboard` displays the exact confirmed toast copy (via `response.message` or deterministic formatting). |
| F-8 | **nit** | **Unspecified deterministic sort order on list endpoints** (`design.md` — `GET /api/manager/leave-requests` & `GET /api/employee/leave-history`): Manager pending list has no defined sort order, and employee history says "most recent first" without specifying the sort key. | Define explicit sort orders (e.g., `createdAt` descending with `id` tie-breaker for both, or `createdAt` ascending FIFO for manager queue) so UI rendering and automated test assertions are deterministic. |
| F-9 | **nit** | **Runtime `store.json` git hygiene and CORS note** (`design.md` — Module design & Rollout): `server/data/store.json` is generated at runtime and could dirty git diffs during manual demos. Also, `app.ts` does not mention CORS handling (unlike [architecture.md](./architecture.md)). | Add `server/data/store.json` and `*.tmp` to `.gitignore` inside `outputs/EPMCDMETST-68518/src/`. Rely on Vite `/api` proxy in dev (and Express static serving if built), or note minimal CORS config allowing `X-User-Id` if decoupled. |

---

## Requirement coverage

| AC ID | Requirement Summary | Design Coverage | Status | Notes |
|-------|---------------------|-----------------|--------|-------|
| **AC-1** | `Reject` button shown for each `Pending` direct-report request on Manager Dashboard | `GET /api/manager/leave-requests?status=Pending` + `ManagerDashboard` table | **Covered** | Direct-report filter enforced server-side (`employee.managerId === actor.id`). |
| **AC-2** | Clicking `Reject` opens optional comment dialog | `RejectLeaveDialog` modal with empty optional `<textarea>`, `Confirm Reject`, `Cancel` | **Covered** | Accessible modal attributes (`role="dialog"`, `aria-modal="true"`) specified. |
| **AC-3** | Confirming rejection updates status `Pending -> Rejected` | `POST /api/leave-requests/:id/reject` + `LeaveRequestService` + `ILeaveRepository` | **Covered** | Subject to F-1 lock/persistence discipline. |
| **AC-4** | Optional comment <= 500 chars after trim saved; omitted/whitespace-only -> `null`; > 500 rejected | `comment.validation.ts` + `RejectLeaveDialog` counter & inline error (no silent `maxLength` truncation) | **Covered** | Matches confirmed Stage 3 decision (see F-7). |
| **AC-5** | Employee leave balance NOT deducted on rejection | `ILeaveRepository` exposes no `LeaveBalance` mutation method; verified by before/after snapshot tests | **Covered** | Fix example fixture discrepancy in F-6. |
| **AC-6** | Rejected request removed from manager's pending list | `ManagerDashboard` removes row on `200 OK`; backend `status=Pending` excludes `Rejected` | **Covered** | — |
| **AC-7** | Success confirmation message displayed to manager | `ToastBanner` with confirmed copy `Leave request for <Employee Name> has been rejected.` | **Covered** | Ensure UI renders exact confirmed copy (see F-7). |
| **AC-8** | Employee views `Rejected` status and manager comment in Employee Leave History | `GET /api/employee/leave-history` + `EmployeeLeaveHistory` (React text interpolation, explicit empty indicator for `null`) | **Covered** | XSS-safe rendering verified; align endpoint role table (F-3). |
| **AC-9** | Cancelling/dismissing dialog leaves request unchanged | `Cancel`, close (`×`), `Escape`, backdrop close dialog locally with zero HTTP calls | **Covered** | — |
| **AC-10** | `Reject` button disabled when request state is stale (not `Pending`) | `ManagerDashboard` disables `Reject` when `request.status !== 'Pending'` | **Covered** | Strengthened by updating local row status on `409` before refetch (F-4). |
| **AC-11** | Direct-report-only authorization enforced on server; role switcher simulates manager/employee | `actorContext` (`X-User-Id`), `LeaveRequestService` (`FORBIDDEN_ROLE`, `NOT_DIRECT_REPORT`), `UserRoleSwitcher` | **Covered** | Address manager-switch UI reset & stale-fetch race (F-2). |
| **AC-12** | `rejectedBy` and `rejectedAt` stored on rejection | Server-stamped in `LeaveRequestService` using `req.actor.id` and injected `IClock` | **Covered** | Client-supplied audit fields ignored. |
| **AC-13** | Backend returns `409 Conflict` for non-`Pending` rejects; UI refreshes pending list | `INVALID_STATE_TRANSITION` (`409`) with `details.currentStatus`; UI closes dialog, warns, refetches | **Covered** | Concurrent double-reject test included; ensure F-1 avoids mutex deadlock. |

### Cross-cutting technical checks

- **Security & XSS:** Server-side authorization (`req.actor` resolved from repository), no client-supplied `managerId`/`employeeId` query params (IDOR prevention), `16kb` JSON body limit, `X-Content-Type-Options: nosniff`, React default text escaping (no `dangerouslySetInnerHTML`), and no secrets in code or logs `(confirmed)`.
- **Legacy replacement & scope boundaries:** Explicitly deletes `outputs/EPMCDMETST-68518/src/leave_rejection/` and excludes notifications, approval flows, and manager history tabs per [clarifications.md](./clarifications.md) `(confirmed)`.
- **Testability:** Strong separation of concerns (`createApp({ repository, clock })`, `InMemoryLeaveRepository`, `JsonFileLeaveRepository` temp-dir tests, `supertest` API tests, Testing Library component tests, and `Promise.all` concurrent double-reject test) `(inferred)`.

---

## Residual risks

- **Single-process persistence boundary `(inferred)`:** `JsonFileLeaveRepository` with an in-process mutex is safe for a single Node.js process, but would not coordinate across multiple server instances. Acceptable for this standalone workspace story; `ILeaveRepository` isolates future database migration.
- **Simulated authentication `(confirmed)`:** `X-User-Id` header trusts the client-chosen persona by design for local role-switching demos. Isolating it inside `middleware/actorContext.ts` limits migration blast radius if real auth is ever added.
- **JavaScript UTF-16 `.length` counting `(inferred)`:** Multi-code-unit Unicode characters (such as certain emojis) count as 2 via `.length`. Using `.length` consistently in both React and Express ensures client/server parity and is acceptable unless grapheme-cluster counting is specifically requested.

---

## Recommendation

**Recommendation: `conditional-go`**

The design is complete, well-structured, and ready to proceed to Stage 5 (`implementation-plan`) **provided the following required changes are incorporated into the implementation plan and code** (no full redesign is needed):

1. **Resolve F-1 (Major):** Design `JsonFileLeaveRepository` so `updateLeaveRequest` does not re-acquire the non-reentrant `runExclusive` lock (preventing deadlocks), write to a unique temp file and rename **before** committing to in-memory state, serve reads from the in-memory snapshot, and handle Windows `EPERM`/`EBUSY` rename retries.
2. **Resolve F-2 (Major):** Reset `selectedRequest` and `submitError` and cancel/ignore stale in-flight fetches (`AbortController` or sequence guard) whenever `activeUser.id` changes in `ManagerDashboard`.
3. **Resolve F-3 through F-7 (Minor):** Enforce `role === 'employee'` consistently on `GET /api/employee/leave-history`; close dialog + refresh on `404` and mark local row status from `409` `details.currentStatus` while refetching; reject non-plain-object JSON bodies (e.g. `[]`) with `400`; fix the `emp-1` Sick balance example (`usedDays: 0, remainingDays: 10`); and treat the three Stage 3 decisions as confirmed.
