# Implementation Plan — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md), [design.md](./design.md), [design-review.md](./design-review.md)

## Summary

This plan breaks the approved technical design ([design.md](./design.md)) and conditional-go design review ([design-review.md](./design-review.md)) for **EPMCDMETST-68518 (Manager Dashboard - Rejecting Leave Request)** into 11 ordered, testable implementation steps inside `outputs/EPMCDMETST-68518/src/`.

All confirmed scope and behavior decisions from [clarifications.md](./clarifications.md) are locked in `(confirmed)`:
- **Stack & layout:** React 18 + TypeScript (Vite) frontend (`client/`), Node.js + Express + TypeScript backend (`server/`), and shared DTO types (`shared/`), **replacing** the legacy prototype files under `outputs/EPMCDMETST-68518/src/leave_rejection/`.
- **Authorization & role simulation:** Direct-report-only rejection enforced on the backend; simulated persona switching via `UserRoleSwitcher` and `X-User-Id` header.
- **Validation, audit & balance rules:** Optional comment capped at 500 characters **after trimming**; trimmed non-empty comment persisted; omitted or whitespace-only comment stored as `null`; `rejectedBy` and `rejectedAt` stamped server-side; employee leave balance left untouched on rejection; notifications out of scope.
- **Stale state & UI copy:** Manager Dashboard displays `Pending` direct-report requests only; `Reject` button is disabled when status is not `Pending`; backend returns `409 Conflict` on non-`Pending` rejects and UI refreshes the list; exact success toast copy is `Leave request for <Employee Name> has been rejected.`; minimal Employee Leave History view is in scope for end-to-end AC-8 verification.

### Design-review findings incorporated into this plan

| Finding | Severity | Resolution planned | Step(s) |
|---------|----------|--------------------|---------|
| **F-1** | major | `JsonFileLeaveRepository` acquires its non-reentrant promise-queue mutex strictly at `runExclusive` (never re-acquired inside `updateLeaveRequest` / scoped transaction handle), uses copy-on-write (writes to unique temp file `store.json.<pid>.<uuid>.tmp` and renames **before** updating the in-memory snapshot), serves reads from the in-memory snapshot, and applies bounded retry on Windows `EPERM`/`EBUSY` rename errors. | Step 3, Step 6 |
| **F-2** | major | `ManagerDashboard`'s `activeUser.id` effect immediately resets `selectedRequest = null` and `submitError = null`, and aborts/ignores stale in-flight fetches using `AbortController` (plus request-sequence guard) when switching between manager personas. | Step 8, Step 10 |
| **F-3** | minor | `GET /api/employee/leave-history` strictly enforces `actor.role === 'employee'` (`403 FORBIDDEN_ROLE` for non-employees), matching the error contract. | Step 5, Step 6 |
| **F-4** | minor | On `404 LEAVE_REQUEST_NOT_FOUND`, `ManagerDashboard` closes the dialog, displays a warning/error toast, and refreshes the pending list. On `409 Conflict`, it immediately updates the row's local `status` using `error.details.currentStatus` (disabling `Reject` per AC-10) before/while refetching the pending list. | Step 8, Step 10 |
| **F-5** | minor | `POST /api/leave-requests/:id/reject` normalizes `req.body === undefined` to `{}` (supporting empty body) and rejects non-plain-object JSON payloads (`null`, arrays `[]`, primitives) with `400` (`INVALID_JSON` / `INVALID_REQUEST_BODY`). | Step 5, Step 6 |
| **F-6** | minor | `seedData.ts` sets `emp-1` (Carol Davis) Sick leave balance to `{ totalDays: 10, usedDays: 0, remainingDays: 10 }` so seeded balances strictly reflect `Approved` requests only (matching AC-5). | Step 3, Step 6 |
| **F-7** | minor | All three Stage 3 decisions (trim-before-500-cap, exact toast `Leave request for <Employee Name> has been rejected.`, Pending-only Manager Dashboard) are implemented as `(confirmed)` requirements. | Step 4, Step 8, Step 10 |
| **F-8** | nit | Deterministic list ordering `(inferred)`: both `GET /api/manager/leave-requests` and `GET /api/employee/leave-history` sort by `createdAt` descending with `id` ascending as tie-breaker. | Step 4, Step 6 |
| **F-9** | nit | Add `outputs/EPMCDMETST-68518/src/.gitignore` ignoring `server/data/store.json`, `*.tmp`, `node_modules/`, and build outputs. Rely on Vite `/api` proxy in dev (no broad CORS wildcard; minimal `X-User-Id`-aware CORS only if needed for decoupled runs `(inferred)`). | Step 1, Step 5 |

---

## Tasks

| # | Task | Outcome | Depends on |
|---|------|---------|------------|
| 1 | Remove legacy `leave_rejection/` prototype and scaffold workspace | Legacy 5 prototype files deleted; root, `server/`, and `client/` package manifests, TS configs, Vite `/api` proxy config, and `.gitignore` (**F-9**) created. | — |
| 2 | Define shared domain types and API contracts (`shared/types.ts`) | Shared TypeScript types for `User`, `LeaveRequest`, `LeaveBalance`, DTOs, error codes, and endpoint payloads compile cleanly under strict mode. | 1 |
| 3 | Implement deterministic seed data and repositories (`InMemoryLeaveRepository`, `JsonFileLeaveRepository`) | `ILeaveRepository` implemented with no balance mutation method (AC-5), corrected `emp-1` Sick balance (**F-6**), and safe locking/copy-on-write/unique-temp/Windows-rename-retry persistence (**F-1**). | 2 |
| 4 | Implement domain errors, comment validation, and `LeaveRequestService` | Pure `comment.validation.ts` (trim-first 500-char cap, whitespace-only -> `null`, **F-7**), server-side direct-report authz, `409` state guard, server-stamped `rejectedBy`/`rejectedAt`, and deterministic sorting (**F-8**). | 3 |
| 5 | Implement Express middleware, routes, app factory, entrypoint, and `reset-data` script | `createApp({ repository, clock })` exposes all 5 endpoints with `actorContext` (`X-User-Id`), strict `employee` role check on history (**F-3**), plain-object/empty-body validation (**F-5**), `16kb` JSON limit, `X-Content-Type-Options: nosniff`, and structured stdout logging. | 4 |
| 6 | Write and run backend unit & API integration tests | Vitest + `supertest` suite passes for domain rules, `JsonFileLeaveRepository` temp-dir & atomic persistence (**F-1**), concurrent `Promise.all` double-reject (`200` + `409`), error codes (`400`/`401`/`403`/`404`/`409`), balance invariance, and deterministic ordering. | 5 |
| 7 | Implement frontend API client, `App` shell, `UserRoleSwitcher`, `StatusBadge`, `ToastBanner`, and base CSS | SPA loads personas from `GET /api/users`, switches manager/employee views, sends `X-User-Id` via `leaveApi.ts`, parses `ApiErrorResponse`, and renders accessible status pills and toast notifications. | 2, 5 |
| 8 | Implement `RejectLeaveDialog` and `ManagerDashboard` | Pending-only manager table (**F-7**), disabled `Reject` on non-`Pending` rows (AC-10), accessible modal with trimmed char counter (no silent `maxLength` truncation), double-submit guard, exact confirmed toast (**F-7**), persona-switch reset + `AbortController` (**F-2**), and `404`/`409` recovery with immediate local status fallback (**F-4**). | 7 |
| 9 | Implement `EmployeeLeaveHistory` | Minimal employee view renders leave balance cards (AC-5), request table with `Rejected` status, React-escaped plain-text manager comment (`"No comment provided"` when `null`), rejection audit metadata (AC-8, AC-12), and `AbortController` on persona change. | 7 |
| 10 | Write and run frontend component tests | Vitest + Testing Library + `user-event` suite passes for AC-1, AC-2, AC-4, AC-6, AC-7 (exact toast), AC-8 (including `<script>` XSS escape check), AC-9, AC-10, AC-11, AC-13, **F-2**, and **F-4**. | 8, 9 |
| 11 | Execute full build, test suite, and end-to-end manual walkthrough | `npm run build`, `npm test`, `npm run reset-data`, and live dev-server walkthrough confirm all 13 acceptance criteria (`AC-1`–`AC-13`) with zero console/server errors. | 6, 10 |

### Ordered step details

1. **Step 1 — Remove legacy prototype & scaffold workspace `(confirmed)` / `(inferred)`:**
   - Delete the entire legacy `outputs/EPMCDMETST-68518/src/leave_rejection/` directory (5 prototype files listed under Touchpoints).
   - Create root `outputs/EPMCDMETST-68518/src/package.json` (npm workspaces or coordinated scripts: `dev`, `build`, `test`, `test:server`, `test:client`, `reset-data`), `tsconfig.base.json` (`strict: true`), and `.gitignore` ignoring `server/data/store.json`, `server/data/*.tmp`, `node_modules/`, and `dist/` (**F-9**).
   - Create `server/package.json`, `server/tsconfig.json`, `client/package.json`, `client/tsconfig.json`, `client/vite.config.ts` (proxying `/api` to `http://localhost:3001`), and `client/index.html`.

2. **Step 2 — Shared types & API contracts `(inferred)`:**
   - Create `outputs/EPMCDMETST-68518/src/shared/types.ts` exporting `UserRole`, `LeaveType`, `LeaveStatus`, `User`, `UserSummary`, `LeaveRequest`, `ManagerLeaveRequestDto`, `EmployeeLeaveRequestDto`, `LeaveBalance`, `LeaveBalanceDto`, `RejectLeaveRequestBody`, `RejectLeaveResponse`, `ManagerLeaveRequestsResponse`, `EmployeeLeaveHistoryResponse`, `UsersResponse`, `ApiErrorCode`, and `ApiErrorResponse`.

3. **Step 3 — Seed data & repository layer `(confirmed)` / `(inferred)`:**
   - Implement `server/src/repositories/leave.repository.ts` defining `IClock` and `ILeaveRepository` (intentionally omitting any `LeaveBalance` write/update method to structurally enforce AC-5).
   - Implement `server/src/repositories/seedData.ts` with deterministic managers (`mgr-1`, `mgr-2`), employees (`emp-1`, `emp-2`, `emp-3`), leave requests (`lr-101`–`lr-105`, `lr-201`), and leave balances where `usedDays` equals only seeded `Approved` days (`emp-1` Sick: `totalDays: 10, usedDays: 0, remainingDays: 10` per **F-6**).
   - Implement `server/src/repositories/inMemoryLeave.repository.ts` with deep-cloned state and promise-queue `runExclusive`.
   - Implement `server/src/repositories/jsonFileLeave.repository.ts` addressing **F-1**:
     - Load `store.json` on initialization (auto-seed atomically on `ENOENT`; fail fast with a clear error on corrupt JSON).
     - Keep an in-memory snapshot and serve all reads from cloned snapshot data so readers never contend on file handles.
     - Acquire the non-reentrant promise-queue mutex **only** in `runExclusive` (never re-acquired inside `updateLeaveRequest`, preventing deadlock; optionally pass a scoped transaction handle or enforce internal unlocked helper).
     - Perform copy-on-write on `updateLeaveRequest`: build next snapshot without mutating current in-memory state, write JSON to a unique temp path (`store.json.<pid>.<crypto.randomUUID()>.tmp`), rename temp file onto `store.json` with bounded exponential/short retry on Windows `EPERM`/`EBUSY` (cleaning up temp file on unrecoverable failure), and swap the in-memory snapshot **only after** rename succeeds.

4. **Step 4 — Errors, comment validation & `LeaveRequestService` `(confirmed)` / `(inferred)`:**
   - Implement `server/src/errors.ts` (`AppError`, `ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`).
   - Implement `server/src/services/comment.validation.ts`: accept `undefined | null` -> `null`; reject non-string values with `ValidationError` (`INVALID_COMMENT_TYPE`); trim string; if empty -> `null`; if `trimmed.length > 500` -> `ValidationError` (`COMMENT_TOO_LONG`) (**F-7**).
   - Implement `server/src/services/leaveRequest.service.ts`:
     - `listPendingForManager(actor, statusFilter)`: verify `actor.role === 'manager'`, validate `statusFilter`, query direct reports (`employee.managerId === actor.id`), sort by `createdAt` desc then `id` asc (**F-8**).
     - `rejectLeaveRequest(actor, requestId, rawComment)`: enforce check precedence from [design.md](./design.md) inside `repository.runExclusive` (`role` -> `exists` -> `direct report` -> `comment validation` -> `status === 'Pending'` returning `409 INVALID_STATE_TRANSITION` with `{ leaveRequestId, currentStatus }` -> mutate status, `managerComment`, `rejectedBy`, `rejectedAt` via injected `IClock`; never touch balances). Return response message `Leave request for <Employee Name> has been rejected.` (**F-7**).
     - `getEmployeeLeaveHistory(actor)`: verify `actor.role === 'employee'` (**F-3**), return active employee's balances and requests sorted by `createdAt` desc then `id` asc (**F-8**), including `rejectedByName` resolved from users.

5. **Step 5 — Express middleware, routes & server entrypoint `(inferred)`:**
   - Implement `middleware/actorContext.ts` (resolves `X-User-Id` via `ILeaveRepository`; `401 ACTOR_REQUIRED` / `ACTOR_NOT_FOUND`), `middleware/requestLogger.ts` (structured stdout logs without secrets), and `middleware/errorHandler.ts` (maps `AppError` and malformed-JSON `SyntaxError` to `ApiErrorResponse`).
   - Implement routes: `health.routes.ts` (`GET /api/health`), `users.routes.ts` (`GET /api/users`), `managerLeave.routes.ts` (`GET /api/manager/leave-requests`), `leaveRequest.routes.ts` (`POST /api/leave-requests/:id/reject` with **F-5** plain-object/empty-body guard), and `employeeLeave.routes.ts` (`GET /api/employee/leave-history` enforcing **F-3**).
   - Implement `server/src/app.ts` (`createApp({ repository, clock })` with `express.json({ limit: '16kb' })`, `X-Content-Type-Options: nosniff`), `server/src/index.ts` (listens on `PORT` default `3001`), and a `reset-data` script to recreate `store.json` from `seedData.ts`.

6. **Step 6 — Backend unit & API integration tests `(inferred)`:**
   - Add Vitest suites covering `comment.validation.ts`, `leaveRequest.service.ts`, `jsonFileLeave.repository.ts` (isolated `fs.mkdtemp` directory: auto-seed, persistence across reload, no deadlock inside `runExclusive`, copy-on-write resilience on failure, corrupt JSON fail-fast), and `supertest` API tests against `createApp` for all endpoints, status codes, balance invariance, non-object JSON body (`[]` -> `400`), `emp-1` Sick balance invariant, and `Promise.all` concurrent double-reject.

7. **Step 7 — Frontend API client & app shell `(confirmed)` / `(inferred)`:**
   - Implement `client/src/api/leaveApi.ts` attaching `X-User-Id`, supporting `AbortSignal` for GET requests (**F-2**), and throwing a typed `ApiClientError` carrying `status`, `code`, `message`, and `details`.
   - Implement `App.tsx`, `UserRoleSwitcher.tsx`, `StatusBadge.tsx`, `ToastBanner.tsx`, `main.tsx`, and `styles/app.css`. Switching personas clears stale toasts and switches cleanly between `ManagerDashboard` (`manager`) and `EmployeeLeaveHistory` (`employee`).

8. **Step 8 — `RejectLeaveDialog` & `ManagerDashboard` `(confirmed)` / `(inferred)`:**
   - Implement `RejectLeaveDialog.tsx`: accessible modal (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`), optional `<textarea>` without silent HTML `maxLength`, live `${trimmed.length} / 500` counter, inline error + disabled `Confirm Reject` when `trimmed.length > 500`, disabled controls while `isSubmitting`, and `Cancel` / `×` / `Escape` / backdrop dismissal with zero API calls (AC-2, AC-4, AC-9).
   - Implement `ManagerDashboard.tsx`: Pending-only direct-report table (**F-7**), disabled `Reject` button when `request.status !== 'Pending'` (AC-10), `activeUser.id` effect that immediately resets `selectedRequest = null`, `submitError = null`, and aborts/ignores stale fetches via `AbortController` (**F-2**), `200 OK` row removal + exact toast `Leave request for <Employee Name> has been rejected.` (**F-7**), `409 Conflict` local row status update from `details.currentStatus` + close dialog + warning toast + refetch (**F-4**), `404` close dialog + toast + refetch (**F-4**), and `400`/`403`/`500`/network error retention inside dialog without removing the row.

9. **Step 9 — `EmployeeLeaveHistory` `(confirmed)` / `(inferred)`:**
   - Implement `EmployeeLeaveHistory.tsx`: fetches `GET /api/employee/leave-history` with `AbortController` keyed on `activeUser.id`, displays balance summary cards (`Total`, `Used`, `Remaining`) per leave type (AC-5), and renders all employee leave requests with `StatusBadge`, plain React text `{req.managerComment ?? 'No comment provided'}` (XSS-safe), and rejection metadata (`rejectedByName`, formatted `rejectedAt`) (AC-8, AC-12).

10. **Step 10 — Frontend component tests `(inferred)`:**
    - Add Vitest + `@testing-library/react` + `@testing-library/user-event` (`jsdom`) tests verifying `ManagerDashboard`, `RejectLeaveDialog`, `EmployeeLeaveHistory`, and `App` persona switching across all UI ACs and design-review findings **F-2**, **F-4**, and **F-7**.

11. **Step 11 — Full build, test verification & rollout walkthrough `(inferred)`:**
    - Run `npm install`, `npm run build`, `npm test`, and `npm run reset-data` inside `outputs/EPMCDMETST-68518/src/`.
    - Start `npm run dev` (Express on `3001`, Vite on `5173`) and execute the manual walkthrough verifying `AC-1` through `AC-13` end-to-end.

---

## Touchpoints

All file additions, modifications, and removals are strictly scoped to `outputs/EPMCDMETST-68518/src/`.

### Legacy files to remove (Step 1) `(confirmed)`

- `outputs/EPMCDMETST-68518/src/leave_rejection/web/static/app.css`
- `outputs/EPMCDMETST-68518/src/leave_rejection/web/static/app.js`
- `outputs/EPMCDMETST-68518/src/leave_rejection/web/templates/base.html`
- `outputs/EPMCDMETST-68518/src/leave_rejection/web/templates/manager_dashboard.html`
- `outputs/EPMCDMETST-68518/src/leave_rejection/web/templates/employee_history.html`
- *(Remove now-empty `outputs/EPMCDMETST-68518/src/leave_rejection/` directory tree.)*

### Workspace root & shared contracts (Steps 1–2) `(inferred)`

- `outputs/EPMCDMETST-68518/src/package.json`
- `outputs/EPMCDMETST-68518/src/tsconfig.base.json`
- `outputs/EPMCDMETST-68518/src/.gitignore`
- `outputs/EPMCDMETST-68518/src/shared/types.ts`

### Backend modules & tests (Steps 1, 3–6) `(inferred)`

- `outputs/EPMCDMETST-68518/src/server/package.json`
- `outputs/EPMCDMETST-68518/src/server/tsconfig.json`
- `outputs/EPMCDMETST-68518/src/server/vitest.config.ts`
- `outputs/EPMCDMETST-68518/src/server/src/index.ts`
- `outputs/EPMCDMETST-68518/src/server/src/app.ts`
- `outputs/EPMCDMETST-68518/src/server/src/errors.ts`
- `outputs/EPMCDMETST-68518/src/server/src/scripts/resetData.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/actorContext.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/requestLogger.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/errorHandler.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/health.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/users.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/managerLeave.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/leaveRequest.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/employeeLeave.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/services/comment.validation.ts`
- `outputs/EPMCDMETST-68518/src/server/src/services/leaveRequest.service.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/leave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/seedData.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/inMemoryLeave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/jsonFileLeave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/comment.validation.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/leaveRequest.service.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/jsonFileLeave.repository.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/api.integration.test.ts`

### Frontend modules & tests (Steps 1, 7–10) `(inferred)`

- `outputs/EPMCDMETST-68518/src/client/package.json`
- `outputs/EPMCDMETST-68518/src/client/tsconfig.json`
- `outputs/EPMCDMETST-68518/src/client/vite.config.ts`
- `outputs/EPMCDMETST-68518/src/client/index.html`
- `outputs/EPMCDMETST-68518/src/client/src/main.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/App.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/api/leaveApi.ts`
- `outputs/EPMCDMETST-68518/src/client/src/components/UserRoleSwitcher.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/ManagerDashboard.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/RejectLeaveDialog.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/EmployeeLeaveHistory.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/StatusBadge.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/ToastBanner.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/styles/app.css`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/setup.ts`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/RejectLeaveDialog.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/ManagerDashboard.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/EmployeeLeaveHistory.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/App.test.tsx`

*(Note: `outputs/EPMCDMETST-68518/src/server/data/store.json` is generated at runtime and gitignored per **F-9**.)*

---

## Verification checkpoints

### Automated & manual checkpoint matrix (mapped to `AC-1`–`AC-13`)

| Checkpoint | Step | Layer | AC / Finding Coverage | Pass Criteria |
|------------|------|-------|-----------------------|---------------|
| **CP-1: Workspace & TypeScript build** | 1–2 | Build | Scaffold, **F-9** | Legacy `leave_rejection/` removed; `shared/`, `server/`, `client/` typecheck (`tsc --noEmit`) with zero errors. |
| **CP-2: Repository persistence & locking** | 3, 6 | Backend unit/integration | AC-3, AC-5, AC-13, **F-1**, **F-6** | Temp-dir `JsonFileLeaveRepository` tests verify auto-seed, corrected `emp-1` Sick balance (`usedDays: 0, remainingDays: 10`), reload durability, zero deadlock inside `runExclusive`, copy-on-write on rename failure, unique temp filenames, and fail-fast on corrupt JSON. |
| **CP-3: Comment validation & service rules** | 4, 6 | Backend unit | AC-3, AC-4, AC-5, AC-11, AC-12, AC-13, **F-7**, **F-8** | `undefined`/`null`/`""`/`"   \n\t "` -> `null`; 500-char trimmed accepted; 501-char trimmed -> `400 COMMENT_TOO_LONG`; leading/trailing spaces trimmed; non-string -> `400`; balances bit-for-bit unchanged; fixed `IClock` stamps `rejectedBy`/`rejectedAt`; deterministic sort order verified. |
| **CP-4: Express API integration & concurrency** | 5, 6 | Backend API (`supertest`) | AC-1, AC-3–AC-8, AC-11–AC-13, **F-3**, **F-5** | `GET /api/manager/leave-requests` returns only `Pending` direct reports; `POST /reject` returns `200` (with exact message), `400` (malformed JSON, `[]`, non-string, `>500`), `401` (missing/unknown `X-User-Id`), `403` (employee or non-direct-report manager), `404` (unknown ID), `409` (`Approved`/`Rejected`/`Cancelled`); `GET /api/employee/leave-history` returns `403` for managers; `Promise.all` double-reject yields exactly one `200` and one `409`. |
| **CP-5: Frontend rejection dialog & dashboard** | 8, 10 | Frontend component | AC-1, AC-2, AC-4, AC-6, AC-7, AC-9, AC-10, AC-13, **F-2**, **F-4**, **F-7** | Clicking `Reject` opens modal; `Cancel`/`Escape`/backdrop fires 0 API calls; `>500` trimmed chars disables submit & shows inline error; double-click prevented while submitting; `200 OK` removes row & shows `Leave request for <Employee Name> has been rejected.`; non-`Pending` row renders `Reject` disabled; switching `mgr-1` -> `mgr-2` closes dialog, clears error, and discards stale in-flight response; `404` closes dialog & refreshes; `409` updates local row status immediately, closes dialog, warns, & refreshes. |
| **CP-6: Employee Leave History & XSS safety** | 9, 10 | Frontend component | AC-5, AC-8, AC-11, AC-12 | Switching to employee shows balance cards and history rows with `Rejected` badge, `rejectedByName`/`rejectedAt`, `"No comment provided"` for `null`, and literal text rendering of `<script>alert(1)</script>` with no script execution. |
| **CP-7: End-to-end manual walkthrough** | 11 | Manual / Live dev servers | **AC-1–AC-13** | Run `npm run reset-data` & `npm run dev`: (1) As `Alice Chen (mgr-1)`, verify only `lr-101` & `lr-102` appear (not `lr-201`); (2) Open Reject on `lr-101`, click Cancel -> unchanged; (3) Reject `lr-101` with a comment -> toast `Leave request for Carol Davis has been rejected.`, row removed; (4) Reject `lr-102` with whitespace-only comment -> succeeds, stored as `null`; (5) Switch to `Carol Davis (emp-1)` -> verify `lr-101` shows `Rejected`, saved comment, audit info, and unchanged Annual balance (`16` remaining); (6) Switch to `Bob Patel (mgr-2)` -> verify only `lr-201` appears; (7) Verify stale `409` refresh via two browser tabs or curl against an already-rejected ID. |

### Rollout order (local workspace bring-up) `(inferred)`

1. **Clean & install:** Remove `leave_rejection/`, scaffold packages, run `npm install` in `outputs/EPMCDMETST-68518/src/`.
2. **Backend first:** Build & verify `shared/` + `server/` (`npm run test:server`) so HTTP contracts and persistence are green before UI wiring.
3. **Frontend second:** Build & verify `client/` (`npm run test:client`) against the confirmed API contracts.
4. **Integrated build & demo reset:** Run `npm run build`, `npm test`, `npm run reset-data`, and `npm run dev` to perform **CP-7**.

---

## Risks / rollback

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| **Windows file-lock transient error during atomic rename (`EPERM`/`EBUSY`)** `(inferred)` | Medium | Medium | Unique temp filenames (`store.json.<pid>.<uuid>.tmp`), bounded retry loop on `EPERM`/`EBUSY`, copy-on-write snapshot commit only after rename succeeds (**F-1**). |
| **Accidental nested mutex lock in `JsonFileLeaveRepository`** `(inferred)` | Low (with F-1) | High | Keep mutex acquisition strictly at `runExclusive`; write dedicated unit test calling `runExclusive` -> `updateLeaveRequest` with a timeout assertion (**CP-2**). |
| **Stale React state on fast persona switching** `(inferred)` | Medium | Medium | Reset `selectedRequest`/`submitError` and abort in-flight fetches via `AbortController` on `activeUser.id` change in both `ManagerDashboard` and `EmployeeLeaveHistory` (**F-2**). |
| **Workspace dependency / Node version friction** `(assumption)` | Low | Medium | Keep dependencies minimal (React 18, Vite, Express 4, Vitest, Testing Library, Supertest, TypeScript) with zero native C++ addons. |
| **Dirty git working tree from runtime `store.json`** `(inferred)` | Medium | Low | Gitignore `server/data/store.json` and `*.tmp` in `outputs/EPMCDMETST-68518/src/.gitignore` (**F-9**); provide `npm run reset-data` for repeatable demos. |

### Rollback strategy

- All changes are isolated to `outputs/EPMCDMETST-68518/src/` and do not touch the SDLC pipeline framework (`src/sdlc_pipeline/`, `agents/`, `.cursor/`) or any shared production service.
- If a defect is found during implementation or verification, revert the affected commits/files under `outputs/EPMCDMETST-68518/src/` via Git (`git checkout -- outputs/EPMCDMETST-68518/src/`) and re-run `npm run reset-data` to restore clean seed state.
