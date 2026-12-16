# Design — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md)

## Design overview

This document specifies the concrete technical design for Jira story **EPMCDMETST-68518 (Manager Dashboard - Rejecting Leave Request)**, translating the approved two-tier architecture in [architecture.md](./architecture.md) into implementable modules, HTTP contracts, TypeScript interfaces, persistence schemas, UI state flows, security controls, and tests.

All application code will reside under `outputs/EPMCDMETST-68518/src/` `(confirmed)`, **replacing** the earlier prototype files currently under `outputs/EPMCDMETST-68518/src/leave_rejection/` `(confirmed)`.

### Key design choices

- **Stack `(confirmed)`:** React 18 + TypeScript (Vite) frontend in `src/client/` paired with a Node.js + Express + TypeScript backend in `src/server/`, sharing domain DTO types via `src/shared/` `(inferred)`.
- **Persistence `(confirmed)` / `(inferred)`:** A repository interface (`ILeaveRepository`) backed at runtime by a local JSON file (`JsonFileLeaveRepository` with an in-process write mutex and atomic temp-file rename) and in automated tests by an in-memory implementation (`InMemoryLeaveRepository`).
- **Simulated user/role switcher `(confirmed)` / `(inferred)`:** The frontend lists seeded personas via `GET /api/users` and sends the selected persona's ID in the `X-User-Id` HTTP request header. Backend middleware resolves the actor on every protected request; no real authentication or secrets are used.
- **Server-enforced domain rules `(confirmed)`:**
  - Managers can reject only leave requests submitted by their **direct reports** (`employee.managerId === actor.id`).
  - Only `Pending` requests can transition to `Rejected`; any non-`Pending` attempt returns `409 Conflict`, and the UI disables `Reject` for non-`Pending` rows and refreshes the list on `409`.
  - Optional comment up to 500 characters; omitted or whitespace-only input is stored as `null`.
  - `rejectedBy` (acting manager ID) and `rejectedAt` (UTC ISO-8601 timestamp) are stamped by the server on rejection.
  - Employee leave balances are deducted only on approval and are **never modified** by rejection.
  - Notifications (email, SMS, in-app) are out of scope.
- **Comment trimming & cap semantics `(assumption — pending answer)`:** Leading and trailing whitespace is trimmed first (`trimmed = comment.trim()`). If `trimmed.length === 0`, `managerComment` is stored as `null`. Otherwise, `trimmed.length <= 500` is enforced (exceeding 500 returns `400 Bad Request`) and `trimmed` is persisted. (See [Open questions](#open-questions) to confirm vs checking raw input length.)

---

## Module design

### Directory layout under `outputs/EPMCDMETST-68518/src/`

Existing legacy prototype files under `outputs/EPMCDMETST-68518/src/leave_rejection/` (`web/static/app.css`, `web/static/app.js`, `web/templates/base.html`, `web/templates/manager_dashboard.html`, `web/templates/employee_history.html`) will be **removed and replaced** `(confirmed)` by the following workspace layout `(inferred)`:

```text
outputs/EPMCDMETST-68518/src/
├── package.json                          # Root workspace scripts (dev, build, test, reset-data)
├── tsconfig.base.json                    # Shared strict TypeScript compiler options
├── shared/
│   └── types.ts                          # Shared DTOs, enums (LeaveStatus, LeaveType, UserRole), API contracts
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── data/
│   │   └── store.json                    # Runtime JSON store (auto-seeded on first run; gitignored or resettable)
│   └── src/
│       ├── index.ts                      # Server entrypoint (loads config, initializes repo, listens on PORT)
│       ├── app.ts                        # Express app factory createApp(deps) for runtime & integration tests
│       ├── errors.ts                     # Typed domain/HTTP errors (AppError, ValidationError, ForbiddenError, NotFoundError, ConflictError)
│       ├── middleware/
│       │   ├── actorContext.ts           # Reads X-User-Id, resolves User via repo, attaches req.actor
│       │   ├── requestLogger.ts          # Structured request/outcome stdout logging (no secrets)
│       │   └── errorHandler.ts           # Maps AppError & JSON parse errors to standardized ApiErrorResponse
│       ├── routes/
│       │   ├── health.routes.ts          # GET /api/health
│       │   ├── users.routes.ts           # GET /api/users (persona list for role switcher)
│       │   ├── managerLeave.routes.ts    # GET /api/manager/leave-requests
│       │   ├── leaveRequest.routes.ts    # POST /api/leave-requests/:id/reject
│       │   └── employeeLeave.routes.ts   # GET /api/employee/leave-history
│       ├── services/
│       │   ├── leaveRequest.service.ts   # Core business rules (authz, validation, state transition, audit, balance guard)
│       │   └── comment.validation.ts     # Pure comment type, trimming, 500-char cap, null normalization helpers
│       └── repositories/
│           ├── leave.repository.ts       # ILeaveRepository interface
│           ├── seedData.ts               # Deterministic initial managers, employees, balances, and leave requests
│           ├── inMemoryLeave.repository.ts  # In-memory implementation (unit/integration tests)
│           └── jsonFileLeave.repository.ts  # JSON-file implementation (in-process mutex + atomic write-rename)
└── client/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts                    # Vite config with /api proxy to Express (default http://localhost:3001)
    ├── index.html
    └── src/
        ├── main.tsx                      # React root mount
        ├── App.tsx                       # App shell, persona state, view routing (Manager vs Employee), toast state
        ├── api/
        │   └── leaveApi.ts               # Typed HTTP client attaching X-User-Id and parsing ApiErrorResponse
        ├── components/
        │   ├── UserRoleSwitcher.tsx      # Persona selector bar (manager / employee switching)
        │   ├── ManagerDashboard.tsx      # Pending direct-report table, Reject trigger, stale-state & 409 handling
        │   ├── RejectLeaveDialog.tsx     # Accessible modal, optional comment textarea, 500-char counter, confirm/cancel
        │   ├── EmployeeLeaveHistory.tsx  # Minimal employee leave history table + leave balance summary cards
        │   ├── StatusBadge.tsx           # Accessible visual status pill (Pending/Approved/Rejected/Cancelled)
        │   └── ToastBanner.tsx           # Confirmation & error notification banner (AC-7)
        └── styles/
            └── app.css                   # Clean, accessible styling
```

### Backend module responsibilities

| Module | Responsibility | Notes |
|--------|----------------|-------|
| `app.ts` | Constructs Express app via `createApp({ repository, clock })`, registers `express.json({ limit: '16kb' })`, security headers (`X-Content-Type-Options: nosniff`), request logger, routes, and centralized `errorHandler`. | Dependency injection of `repository` and `clock` enables deterministic tests `(inferred)`. |
| `middleware/actorContext.ts` | Extracts `X-User-Id` header on protected routes, resolves `User` from `ILeaveRepository`, and sets `req.actor`. Returns `401` if header is missing/blank or user ID is unknown. | Isolated auth boundary simulating identity `(confirmed)` / `(inferred)`. |
| `services/comment.validation.ts` | Validates optional `comment`: accepts `undefined` or `null` -> `null`; rejects non-string types with `ValidationError` (`400`); trims whitespace; returns `null` if trimmed length is `0`; throws `ValidationError` (`400`) if trimmed length `> 500` `(assumption — pending answer)`. | Pure function, shared conceptually with client validation rules. |
| `services/leaveRequest.service.ts` | Implements `listPendingForManager(actor, statusFilter)`, `rejectLeaveRequest(actor, requestId, rawComment)`, and `getEmployeeLeaveHistory(actor)`. Enforces role checks, direct-report scoping, `Pending -> Rejected` guard (`409`), comment normalization, audit stamping (`rejectedBy`, `rejectedAt`), and never writes to `leaveBalances`. | All rejection mutations execute inside `repository.runExclusive(...)` to eliminate read-modify-write races `(inferred)`. |
| `repositories/jsonFileLeave.repository.ts` | Loads `store.json` on startup (seeding via `seedData.ts` if missing), serializes writes via an in-process promise queue mutex, and persists atomically by writing `store.json.tmp` and renaming to `store.json`. | Avoids partial-write corruption and concurrent interleaving `(inferred)`. |
| `repositories/inMemoryLeave.repository.ts` | Deep-clones seeded or custom test fixtures in memory, implementing the exact `ILeaveRepository` contract including `runExclusive`. | Fast, isolated unit/API testing `(inferred)`. |

### Frontend component breakdown and state handling

| Component | Local / Lifted State | Props / Interactions | Key Behaviors |
|-----------|----------------------|----------------------|---------------|
| `App` | `users: UserSummary[]`, `activeUserId: string \| null`, `toast: ToastState \| null`, `usersLoading`, `usersError` | Loads `GET /api/users` on mount; defaults to first seeded manager `(inferred)`. Passes `activeUser` and `onNotify` to active view. | Renders `UserRoleSwitcher` in header. Renders `ManagerDashboard` when `activeUser.role === 'manager'` and `EmployeeLeaveHistory` when `activeUser.role === 'employee'`. Clears stale toasts when switching personas `(inferred)`. |
| `UserRoleSwitcher` | Stateless (controlled by `App`) | `users`, `activeUserId`, `onSelectUser(userId)` | Dropdown grouped or labeled by role (e.g., `Alice Chen (Manager — Engineering)` / `Carol Davis (Employee — reports to Alice Chen)`) so reviewers can immediately verify AC-8 and AC-11 `(confirmed)`. |
| `ManagerDashboard` | `requests: ManagerLeaveRequestDto[]`, `loading`, `loadError`, `selectedRequest: ManagerLeaveRequestDto \| null`, `isSubmitting`, `submitError` | `activeUser`, `onNotify(toast)` | Fetches `GET /api/manager/leave-requests?status=Pending` whenever `activeUser.id` changes. Renders each row with employee name, leave type, date range, days, reason, status badge, and `Reject` button. **Disables `Reject` when `request.status !== 'Pending'`** (AC-10). On success: removes request ID from `requests`, closes dialog, calls `onNotify({ type: 'success', message })` (AC-6, AC-7). On `409 Conflict`: closes dialog, calls `onNotify({ type: 'warning', message })`, and triggers immediate re-fetch of pending requests `(confirmed)`. On other errors (`400`/`403`/`500`/network): keeps row in `requests` and shows error message `(inferred)`. |
| `RejectLeaveDialog` | `comment: string` (reset when `request` changes or dialog closes) | `request`, `isSubmitting`, `submitError`, `onConfirm(comment)`, `onCancel()` | Accessible modal (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`). Displays employee name, leave type, and dates for confirmation context. Optional `<textarea>` with live character counter (`${trimmedLength} / 500`, `(assumption — pending answer)`). Does **not** silently truncate via HTML `maxLength` so pasting `> 500` chars displays an inline validation error and disables `Confirm Reject` `(inferred)`. `Confirm Reject` is disabled while `isSubmitting` is `true` (prevents double-submit) or when `trimmedLength > 500`. `Cancel`, close (`×`), `Escape` key, and backdrop click invoke `onCancel()` (disabled while submitting) with zero API calls (AC-9). |
| `EmployeeLeaveHistory` | `requests: EmployeeLeaveRequestDto[]`, `balances: LeaveBalanceDto[]`, `loading`, `error` | `activeUser` | Fetches `GET /api/employee/leave-history` whenever `activeUser.id` changes. Displays leave balance cards (Total / Used / Remaining per leave type) so AC-5 is directly verifiable, followed by a table of all leave requests showing status badge (`Pending`, `Approved`, `Rejected`, `Cancelled`), `managerComment` rendered as plain React text (or muted `"No comment provided"` when `null`), and rejection audit details (`rejectedByName`, formatted `rejectedAt`) when rejected (AC-8, AC-12). |
| `ToastBanner` | Stateless | `toast`, `onDismiss()` | `role="status"` / `aria-live="polite"` banner for success/warning/error feedback with manual dismiss button and auto-clear timer for success toasts `(inferred)`. |

#### Frontend state transitions for rejection flow `(inferred)`

```text
Dashboard Ready (row status === 'Pending')
   │
   ├─[Click Reject]──► Dialog Open (comment = "", isSubmitting = false)
   │                      │
   │                      ├─[Cancel / Esc / Backdrop]──► Dialog Closed (no API call; row unchanged)
   │                      │
   │                      ├─[trimmed.length > 500]─────► Inline validation error; Confirm disabled
   │                      │
   │                      └─[Click Confirm]────────────► Submitting (Confirm & Cancel disabled)
   │                                                        │
   │                                                        ├─[200 OK]──► Dialog Closed; remove row; show success toast
   │                                                        ├─[409]─────► Dialog Closed; show conflict toast; refetch pending list
   │                                                        └─[400/403/404/500/Net]──► Show error in dialog/banner; keep row intact; re-enable buttons
   │
   └─[Row status !== 'Pending']──► Reject button rendered disabled (AC-10)
```

---

## APIs and interfaces

### Simulated role / user switcher mechanism

Because real authentication (SSO/OAuth/JWT) is out of scope `(confirmed)`, the application simulates actor identity as follows `(inferred)`:

1. On initial load, the SPA calls `GET /api/users` (no actor header required) to retrieve the seeded manager and employee personas.
2. Selecting a persona in `UserRoleSwitcher` sets `activeUserId` in client state.
3. Every protected API call includes the HTTP request header:
   ```http
   X-User-Id: <activeUserId>
   ```
4. Backend `actorContext` middleware looks up `<activeUserId>` in `ILeaveRepository`. If the header is missing/empty or does not match a known user, it immediately responds with `401 Unauthorized`. Otherwise, it attaches the resolved `User` record (including authoritative `role` and `managerId`) to `req.actor`.
5. Client-supplied roles or manager IDs are never trusted; all authorization decisions read `req.actor` from the server-side repository.

### Standardized error response envelope `(inferred)`

All non-2xx responses return JSON with `Content-Type: application/json`:

```json
{
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "Leave request cannot be rejected because its current status is 'Approved'.",
    "details": {
      "leaveRequestId": "lr-104",
      "currentStatus": "Approved"
    }
  }
}
```

### HTTP endpoints

| Method | Path | Actor Header | Required Role | Purpose |
|--------|------|--------------|---------------|---------|
| `GET` | `/api/health` | Optional | Any | Liveness check `(inferred)` |
| `GET` | `/api/users` | Optional | Any | List seeded personas for the User/Role Switcher `(inferred)` |
| `GET` | `/api/manager/leave-requests` | Required (`X-User-Id`) | `manager` | List direct-report leave requests (defaults to `status=Pending`) `(confirmed)` |
| `POST` | `/api/leave-requests/:id/reject` | Required (`X-User-Id`) | `manager` (direct manager of requester) | Reject a pending leave request with optional comment `(confirmed)` |
| `GET` | `/api/employee/leave-history` | Required (`X-User-Id`) | `employee` (or any actor for own records) | Retrieve active employee's leave requests and leave balances `(confirmed)` |

---

#### 1. `GET /api/health` `(inferred)`

- **Response `200 OK`:**
  ```json
  { "status": "ok" }
  ```

---

#### 2. `GET /api/users` `(inferred)`

Returns all seeded users so the frontend `UserRoleSwitcher` can render manager and employee personas.

- **Response `200 OK`:**
  ```json
  {
    "users": [
      {
        "id": "mgr-1",
        "name": "Alice Chen",
        "role": "manager",
        "department": "Engineering",
        "managerId": null,
        "managerName": null
      },
      {
        "id": "emp-1",
        "name": "Carol Davis",
        "role": "employee",
        "department": "Engineering",
        "managerId": "mgr-1",
        "managerName": "Alice Chen"
      }
    ]
  }
  ```

---

#### 3. `GET /api/manager/leave-requests` `(confirmed)`

Returns leave requests belonging **strictly to direct reports** of the active manager (`employee.managerId === req.actor.id`).

- **Headers:** `X-User-Id: <managerId>`
- **Query Parameters:**
  - `status` (optional, default: `Pending`): Allowed values `Pending | Approved | Rejected | Cancelled | all` `(inferred)`. Defaulting to `Pending` serves the Manager Dashboard pending queue (AC-1, AC-6).
- **Response `200 OK`:**
  ```json
  {
    "requests": [
      {
        "id": "lr-101",
        "employeeId": "emp-1",
        "employeeName": "Carol Davis",
        "leaveType": "Annual",
        "startDate": "2026-12-22",
        "endDate": "2026-12-24",
        "days": 3,
        "reason": "Family holiday travel",
        "status": "Pending",
        "managerComment": null,
        "rejectedBy": null,
        "rejectedAt": null,
        "createdAt": "2026-12-10T09:15:00.000Z"
      }
    ]
  }
  ```
- **Error Responses:**
  - `400 Bad Request` (`INVALID_STATUS_FILTER`) — unrecognized `status` query value.
  - `401 Unauthorized` (`ACTOR_REQUIRED` / `ACTOR_NOT_FOUND`) — missing or unknown `X-User-Id`.
  - `403 Forbidden` (`FORBIDDEN_ROLE`) — active user does not have role `manager`.

---

#### 4. `POST /api/leave-requests/:id/reject` `(confirmed)`

Transitions a `Pending` direct-report leave request to `Rejected`, saves the normalized optional comment and audit metadata (`rejectedBy`, `rejectedAt`), and leaves the employee's leave balance untouched.

- **Headers:**
  - `X-User-Id: <managerId>` (required)
  - `Content-Type: application/json`
- **Path Parameters:**
  - `id` — Leave request identifier (e.g., `lr-101`).
- **Request Body:**
  ```json
  {
    "comment": "Team capacity is critically low during the release freeze."
  }
  ```
  - `comment` is optional (`undefined`, `null`, `""`, or whitespace-only all normalize to `null`).
  - An empty JSON object `{}` or empty request body is accepted.
- **Server-Side Check Precedence Order `(inferred)`:**
  1. **Actor lookup (`actorContext`):** Missing/blank `X-User-Id` -> `401` (`ACTOR_REQUIRED`); unknown user ID -> `401` (`ACTOR_NOT_FOUND`).
  2. **Role check:** `actor.role !== 'manager'` -> `403` (`FORBIDDEN_ROLE`).
  3. **JSON/schema check on body:** Malformed JSON -> `400` (`INVALID_JSON`); `comment` present and not `string | null` -> `400` (`INVALID_COMMENT_TYPE`).
  4. **Exclusive lock (`repository.runExclusive`) begins:**
  5. **Existence check:** Leave request `:id` not found -> `404` (`LEAVE_REQUEST_NOT_FOUND`).
  6. **Direct-report authorization check:** Load employee by `request.employeeId`; if `!employee || employee.managerId !== actor.id` -> `403` (`NOT_DIRECT_REPORT`). *(Performed before state/comment checks so managers of other teams cannot infer status of non-direct-report requests.)*
  7. **Comment length check:** Trim `comment`; if `trimmed.length > 500` -> `400` (`COMMENT_TOO_LONG`) `(assumption — pending answer)`. Normalize empty trimmed string to `null`.
  8. **State transition guard:** If `request.status !== 'Pending'` -> `409` (`INVALID_STATE_TRANSITION`, with `details: { leaveRequestId, currentStatus }`) `(confirmed)`.
  9. **Mutation & persistence:** Update `status = 'Rejected'`, `managerComment = normalizedComment`, `rejectedBy = actor.id`, `rejectedAt = clock.now().toISOString()`. Persist via repository. **Do not modify `leaveBalances`.**
- **Response `200 OK`:**
  ```json
  {
    "message": "Leave request for Carol Davis has been rejected.",
    "leaveRequest": {
      "id": "lr-101",
      "employeeId": "emp-1",
      "employeeName": "Carol Davis",
      "leaveType": "Annual",
      "startDate": "2026-12-22",
      "endDate": "2026-12-24",
      "days": 3,
      "reason": "Family holiday travel",
      "status": "Rejected",
      "managerComment": "Team capacity is critically low during the release freeze.",
      "rejectedBy": "mgr-1",
      "rejectedByName": "Alice Chen",
      "rejectedAt": "2026-12-16T10:05:12.345Z",
      "createdAt": "2026-12-10T09:15:00.000Z"
    }
  }
  ```
- **Status Codes Summary:**
  - `200 OK` — Successfully transitioned from `Pending` to `Rejected`.
  - `400 Bad Request` — Malformed JSON, non-string `comment`, or `comment` exceeds 500 characters.
  - `401 Unauthorized` — Missing or unknown `X-User-Id`.
  - `403 Forbidden` — Actor is not a `manager` OR actor is not the requesting employee's direct manager.
  - `404 Not Found` — No leave request exists with `:id`.
  - `409 Conflict` — Leave request exists and belongs to a direct report, but its current status is not `Pending` (e.g., `Approved`, `Rejected`, `Cancelled`).

---

#### 5. `GET /api/employee/leave-history` `(confirmed)`

Returns the active actor's own leave requests (most recent first) and current leave balances so AC-5 and AC-8 are verifiable end-to-end.

- **Headers:** `X-User-Id: <employeeId>`
- **Scope Rule:** Always scoped to `req.actor.id`; accepts no `employeeId` query/path parameter to prevent horizontal access across employees `(inferred)`.
- **Response `200 OK`:**
  ```json
  {
    "employee": {
      "id": "emp-1",
      "name": "Carol Davis",
      "department": "Engineering",
      "managerId": "mgr-1",
      "managerName": "Alice Chen"
    },
    "balances": [
      {
        "leaveType": "Annual",
        "totalDays": 20,
        "usedDays": 4,
        "remainingDays": 16
      },
      {
        "leaveType": "Sick",
        "totalDays": 10,
        "usedDays": 1,
        "remainingDays": 9
      },
      {
        "leaveType": "Personal",
        "totalDays": 5,
        "usedDays": 0,
        "remainingDays": 5
      }
    ],
    "requests": [
      {
        "id": "lr-101",
        "employeeId": "emp-1",
        "leaveType": "Annual",
        "startDate": "2026-12-22",
        "endDate": "2026-12-24",
        "days": 3,
        "reason": "Family holiday travel",
        "status": "Rejected",
        "managerComment": "Team capacity is critically low during the release freeze.",
        "rejectedBy": "mgr-1",
        "rejectedByName": "Alice Chen",
        "rejectedAt": "2026-12-16T10:05:12.345Z",
        "createdAt": "2026-12-10T09:15:00.000Z"
      }
    ]
  }
  ```
- **Error Responses:**
  - `401 Unauthorized` (`ACTOR_REQUIRED` / `ACTOR_NOT_FOUND`) — missing or unknown `X-User-Id`.
  - `403 Forbidden` (`FORBIDDEN_ROLE`) — if called by a user whose role is not `employee` `(inferred)`. *(Managers in this demo have no leave requests of their own; keeping manager and employee endpoints role-partitioned makes authorization rules uniform and testable.)*

### Internal TypeScript interfaces `(inferred)`

```ts
export interface IClock {
  now(): Date;
}

export interface ILeaveRepository {
  listUsers(): Promise<User[]>;
  findUserById(userId: string): Promise<User | null>;
  findDirectReports(managerId: string): Promise<User[]>;

  findLeaveRequestById(requestId: string): Promise<LeaveRequest | null>;
  listLeaveRequestsByEmployeeIds(
    employeeIds: string[],
    status?: LeaveStatus
  ): Promise<LeaveRequest[]>;
  updateLeaveRequest(updated: LeaveRequest): Promise<LeaveRequest>;

  listLeaveBalancesByEmployeeId(employeeId: string): Promise<LeaveBalance[]>;

  /**
   * Serializes read-modify-write operations in-process to prevent race conditions.
   */
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
}

export interface RejectLeaveInput {
  requestId: string;
  comment?: unknown;
}
```

---

## Data models

### Core domain entities

#### `User` `(confirmed)` / `(inferred)`

```ts
export type UserRole = 'manager' | 'employee';

export interface User {
  id: string;                 // e.g., "mgr-1", "emp-1"
  name: string;               // Display name
  email: string;              // Display metadata only (no notifications sent)
  role: UserRole;             // 'manager' | 'employee'
  department: string;         // Team/department label
  managerId: string | null;   // Direct manager's User.id; null for top-level managers
}
```

**Relationship rules:**
- An `employee` belongs to exactly one direct manager via `employee.managerId -> manager.id` `(confirmed)`.
- A `manager` can have zero or more direct reports (`users.filter(u => u.managerId === manager.id)`).

#### `LeaveRequest` `(confirmed)` / `(inferred)`

```ts
export type LeaveType = 'Annual' | 'Sick' | 'Personal';
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface LeaveRequest {
  id: string;                   // Unique request ID, e.g., "lr-101"
  employeeId: string;           // Foreign key -> User.id
  leaveType: LeaveType;         // Category of leave
  startDate: string;            // ISO date YYYY-MM-DD
  endDate: string;              // ISO date YYYY-MM-DD
  days: number;                 // Positive integer/number of requested leave days
  reason: string;               // Employee's original request note
  status: LeaveStatus;          // Initial: 'Pending'; rejection transitions to 'Rejected'
  managerComment: string | null;// Optional rejection comment (<= 500 chars); null if omitted/whitespace-only
  rejectedBy: string | null;    // Acting manager's User.id stamped on rejection; null otherwise
  rejectedAt: string | null;    // UTC ISO-8601 timestamp stamped on rejection; null otherwise
  createdAt: string;            // UTC ISO-8601 submission timestamp
}
```

**State transition invariants:**
- Allowed transition in this story: `Pending -> Rejected` `(confirmed)`.
- Forbidden transitions on reject endpoint: `Approved -> Rejected`, `Rejected -> Rejected`, `Cancelled -> Rejected` (all yield `409 Conflict`, leaving the record unmodified) `(confirmed)`.

#### `LeaveBalance` `(confirmed)` / `(inferred)`

```ts
export interface LeaveBalance {
  employeeId: string;           // Foreign key -> User.id
  leaveType: LeaveType;         // 'Annual' | 'Sick' | 'Personal'
  totalDays: number;            // Annual allocation
  usedDays: number;             // Deducted ONLY for 'Approved' requests
  remainingDays: number;        // Invariant: totalDays - usedDays
}
```

**Balance invariance rule (AC-5) `(confirmed)`:**
- `ILeaveRepository` intentionally exposes **no mutation method for `LeaveBalance`** in this story's scope, structurally guaranteeing that rejecting a leave request cannot deduct or alter `usedDays` or `remainingDays`.

### Persistence file format (`server/data/store.json`) `(inferred)`

```ts
export interface StoreData {
  version: 1;
  users: User[];
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
}
```

### Deterministic seed dataset `(inferred)`

Seeded automatically on first startup when `store.json` does not exist, designed so every acceptance criterion and authorization boundary can be demonstrated immediately:

| Entity | Seeded Records | Purpose |
|--------|----------------|---------|
| **Managers** | `mgr-1` (Alice Chen — Engineering), `mgr-2` (Bob Patel — Product) | Enables testing direct-report scoping and cross-manager `403` (AC-11). |
| **Employees** | `emp-1` (Carol Davis, `managerId: "mgr-1"`), `emp-2` (David Kim, `managerId: "mgr-1"`), `emp-3` (Eva Martinez, `managerId: "mgr-2"`) | Direct reports split across two managers. |
| **Leave Balances** | Annual (20 total), Sick (10 total), Personal (5 total) per employee; `usedDays` matches seeded `Approved` requests only (e.g., Carol has 4 `Approved` Annual days -> 16 remaining). | Proves balance is deducted only on approval and unchanged on rejection (AC-5). |
| **Leave Requests** | `lr-101` (`emp-1`, Annual, 3d, `Pending`); `lr-102` (`emp-2`, Personal, 1d, `Pending`); `lr-103` (`emp-1`, Annual, 4d, `Approved`); `lr-104` (`emp-1`, Sick, 1d, `Rejected` with comment, `rejectedBy: "mgr-1"`, `rejectedAt` set); `lr-105` (`emp-2`, Annual, 2d, `Cancelled`); `lr-201` (`emp-3`, Annual, 5d, `Pending` under `mgr-2`). | Supports happy-path reject with & without comment, list removal while another pending item remains, cross-team `403` (`mgr-1` vs `lr-201`), and `409` tests (`lr-103`, `lr-104`, `lr-105`). |

---

## Error handling and edge cases

### HTTP error mapping table

| HTTP Status | Error Code | Trigger Condition | Backend Behavior | Frontend UI Handling |
|-------------|------------|-------------------|------------------|----------------------|
| `400` | `INVALID_JSON` | Malformed JSON request body | Reject request; no state change | Display error alert; keep pending row intact |
| `400` | `INVALID_COMMENT_TYPE` | `comment` is not `string \| null \| undefined` (e.g., number/object/array) | Reject request; no state change | Display error alert; keep pending row intact |
| `400` | `COMMENT_TOO_LONG` | Trimmed `comment` exceeds 500 characters `(assumption — pending answer)` | Reject request; no state change | Client blocks submit proactively; if received from API, display error inside dialog |
| `400` | `INVALID_STATUS_FILTER` | Invalid `?status=` query parameter on manager list | Reject request | Display load error with retry button |
| `401` | `ACTOR_REQUIRED` / `ACTOR_NOT_FOUND` | Missing or unrecognized `X-User-Id` header | Reject before route handler | Prompt user to re-select a valid persona in switcher |
| `403` | `FORBIDDEN_ROLE` | Non-manager calling manager/reject endpoint, or manager calling employee history endpoint | Reject; log authz denial; no state change | Switcher routes views by role; if triggered, display authorization error banner |
| `403` | `NOT_DIRECT_REPORT` | Manager attempts to reject a request for an employee where `employee.managerId !== actor.id` | Reject; log authz denial; no state change | Display `"You can only reject leave requests from your direct reports."`; keep list consistent |
| `404` | `LEAVE_REQUEST_NOT_FOUND` | `:id` does not match any stored leave request | Reject; no state change | Close dialog, show `"Leave request not found."`, refresh pending list |
| `409` | `INVALID_STATE_TRANSITION` | Target request is not `Pending` (`Approved`, `Rejected`, or `Cancelled`) | Reject; no state or balance change; include `currentStatus` in `details` | Close dialog, show warning toast (e.g., `"This leave request is no longer pending (status: Approved). List refreshed."`), and automatically re-fetch pending list `(confirmed)` |
| `500` | `INTERNAL_ERROR` | Unexpected I/O or runtime failure | Log error stack server-side; return generic message without internal paths/secrets | Keep dialog/row intact so manager can retry; display generic failure message |

### Edge cases and validation details

| Edge Case | Expected Behavior |
|-----------|-------------------|
| **Comment omitted (`{}`), `null`, `""`, or whitespace-only (`"   \n\t  "`)** | Accepted (`200 OK`); persisted as `managerComment: null` (AC-4) `(confirmed)`. Employee history renders `"No comment provided"` (or `—`) rather than blank whitespace. |
| **Comment exactly 500 characters** | Accepted (`200 OK`) and persisted intact (AC-4) `(confirmed)`. |
| **Comment 501+ characters** | Rejected on client (inline error, Confirm disabled) and on server (`400 COMMENT_TOO_LONG`) (AC-4) `(confirmed)`. |
| **Comment with leading/trailing whitespace around valid text (e.g., `"  Budget freeze  "`)** | Trimmed to `"Budget freeze"` before length check and persistence `(assumption — pending answer)`. |
| **Unicode, newlines, and HTML/script characters in comment (e.g., `<script>alert(1)</script>`)** | Stored verbatim (after trim) as plain string; counted by JS `.length` `(inferred)`; rendered strictly as escaped text in React so no HTML/script ever executes. |
| **Cancel / dismiss Reject dialog** | Clicking `Cancel`, pressing `Escape`, or clicking modal backdrop closes dialog without issuing any HTTP request; leave request stays `Pending` in the list (AC-9) `(inferred)`. |
| **Double-click / rapid Confirm submission** | Dialog disables `Confirm Reject` immediately on submit (`isSubmitting = true`). Even if two concurrent HTTP calls arrive at Express, `repository.runExclusive` serializes them: the first transitions `Pending -> Rejected` (`200 OK`), and the second sees `Rejected` and returns `409 Conflict` with no corruption `(inferred)`. |
| **Stale row rendered in UI** | Any row in `ManagerDashboard` with `status !== 'Pending'` renders its `Reject` button with `disabled={true}` and tooltip/aria-label explaining why (AC-10) `(confirmed)`. |
| **Multi-tab stale state race** | Tab A rejects `lr-101` (`200 OK`). Tab B still shows `lr-101` as `Pending` and submits reject -> backend returns `409 Conflict` -> Tab B closes dialog, displays conflict message, and refetches pending list so `lr-101` disappears `(confirmed)`. |
| **Transient network failure during reject** | Reject request fails in `fetch`; row is **not** removed from pending list; error banner appears inside dialog so manager can retry without losing their typed comment `(inferred)`. |
| **Missing vs corrupted `store.json` on startup** | If `store.json` does not exist (`ENOENT`), repository initializes it atomically from `seedData.ts`. If `store.json` exists but contains invalid JSON, server fails fast with a clear startup error rather than silently wiping persisted data `(inferred)`. |
| **Atomic persistence on Windows & POSIX** | `JsonFileLeaveRepository` writes serialized JSON to `store.json.tmp` and renames to `store.json` inside the write mutex so concurrent reads never observe a truncated file `(inferred)`. |

---

## Security and privacy

- **Server-side authorization enforcement `(confirmed)`:** All authorization checks (`actor.role === 'manager'` and `employee.managerId === actor.id`) execute in `LeaveRequestService` on the backend. UI filtering and disabled buttons are treated purely as UX affordances, never as security boundaries.
- **IDOR / horizontal access prevention `(inferred)`:** Neither `GET /api/manager/leave-requests` nor `GET /api/employee/leave-history` accepts a `managerId` or `employeeId` parameter; both derive scope strictly from `req.actor.id` resolved by `actorContext`.
- **Server-controlled audit fields `(confirmed)`:** `rejectedBy` and `rejectedAt` are assigned exclusively by `LeaveRequestService` using `req.actor.id` and `clock.now().toISOString()`. Any client-supplied values for `status`, `rejectedBy`, `rejectedAt`, or `leaveBalances` are ignored.
- **XSS-safe rendering `(confirmed)` / `(inferred)`:** Manager comments are rendered solely through React text interpolation (`{req.managerComment}`), which escapes HTML entities by default. `dangerouslySetInnerHTML` and raw HTML injection are prohibited. The backend sets `X-Content-Type-Options: nosniff` and returns `application/json` for all API routes.
- **Simulated auth boundary `(confirmed)`:** `X-User-Id` header resolution is explicitly a local demo simulation with no real authentication. Encapsulating it inside `middleware/actorContext.ts` ensures a production deployment can swap in verified JWT/session middleware without changing route handlers or service logic.
- **Request size & input hardening `(inferred)`:** Express JSON body parsing is capped (`express.json({ limit: '16kb' })`), and all inputs undergo explicit runtime type and length validation.
- **Secrets & logging hygiene `(confirmed)`:** The application requires no API keys, tokens, or `.env` secrets. Structured stdout logs emit method, path, actor ID, leave request ID, outcome, and status code, and never log secrets or sensitive credentials.

---

## Testability and rollout

### Test strategy and tooling `(inferred)`

- **Test runner:** **Vitest** across both `server/` and `client/` (unified TypeScript support, fast execution).
- **API integration testing:** `supertest` against `createApp({ repository, clock })` without binding network ports.
- **Frontend testing:** `@testing-library/react` + `@testing-library/user-event` with `jsdom` and mocked `leaveApi` (plus real component rendering checks).
- **End-to-end verification:** Local server + client verification using the seeded dataset and `UserRoleSwitcher` (and optional Playwright verification against running dev servers).

### Acceptance criteria traceability to tests

| AC ID | Acceptance Criterion Summary | Test Layer(s) | Verification Scenario |
|-------|------------------------------|---------------|-----------------------|
| **AC-1** | `Reject` button shown for each `Pending` direct-report request on Manager Dashboard | Frontend component + API integration | Manager `mgr-1` sees `lr-101`, `lr-102` with enabled `Reject` buttons; does not see `mgr-2`'s `lr-201` or non-pending requests. |
| **AC-2** | Clicking `Reject` opens optional comment dialog | Frontend component | Clicking `Reject` opens modal with empty optional `<textarea>`, `Confirm Reject`, and `Cancel`. |
| **AC-3** | Confirming rejection updates status `Pending -> Rejected` | Backend unit + API integration + E2E | `POST /api/leave-requests/lr-101/reject` returns `200` with `status: "Rejected"`; persisted in repository. |
| **AC-4** | Optional comment <= 500 chars saved; omitted/whitespace-only stored as `null`; > 500 rejected | Backend unit + API integration + Frontend component | Test `undefined`, `null`, `""`, `"   \n  "` -> `null`; 500-char string -> saved; 501-char string -> UI error + `400 COMMENT_TOO_LONG`. |
| **AC-5** | Employee leave balance NOT deducted on rejection | Backend unit + API integration + E2E | Snapshot employee's `leaveBalances` before and after rejection; assert `totalDays`, `usedDays`, `remainingDays` are bit-for-bit identical. |
| **AC-6** | Rejected request removed from pending list | Frontend component + API integration + E2E | After `200 OK`, row disappears from Manager Dashboard and subsequent `GET /api/manager/leave-requests` omits it. |
| **AC-7** | Success confirmation message displayed to manager | Frontend component + E2E | `ToastBanner` renders confirmation text after `200 OK`. |
| **AC-8** | Employee views `Rejected` status and manager comment in Employee Leave History | API integration + Frontend component + E2E | Switch persona to `emp-1`; verify `lr-101` shows `Rejected` badge, escaped manager comment (including `<script>` XSS test), and unchanged balance. |
| **AC-9** | Cancelling/dismissing dialog leaves request unchanged | Frontend component | Click `Cancel` or press `Escape`; assert zero API calls and row remains `Pending`. |
| **AC-10** | `Reject` button disabled when request state is stale (not `Pending`) | Frontend component | Render `ManagerDashboard` containing an `Approved` or `Rejected` row; assert its `Reject` button has `disabled` attribute. |
| **AC-11** | Direct-report authorization enforced; user/role switcher switches manager & employee | Backend unit + API integration + Frontend component | `emp-1` calling reject -> `403 FORBIDDEN_ROLE`; `mgr-1` calling reject on `lr-201` (`emp-3`, under `mgr-2`) -> `403 NOT_DIRECT_REPORT`; switcher toggles views. |
| **AC-12** | `rejectedBy` and `rejectedAt` stored on rejection | Backend unit + API integration | Inject fixed `IClock`; assert `rejectedBy === "mgr-1"` and `rejectedAt === fixedIsoString`. |
| **AC-13** | Backend returns `409 Conflict` for non-`Pending` reject; UI refreshes pending list | Backend unit + API integration + Frontend component | Reject `lr-103` (`Approved`), `lr-104` (`Rejected`), `lr-105` (`Cancelled`) -> `409 INVALID_STATE_TRANSITION` with balance intact; frontend handles `409` by closing dialog, showing warning, and refetching list. |

### Additional persistence & concurrency tests `(inferred)`

- **`JsonFileLeaveRepository` integration tests:** Run against a temporary OS directory (`fs.mkdtemp`) to verify auto-seeding, round-trip persistence across repository restarts, atomic write behavior, and fail-fast handling on corrupted JSON.
- **Concurrent double-reject test:** Fire two simultaneous `POST /api/leave-requests/lr-101/reject` calls via `Promise.all`; assert exactly one returns `200 OK` and the other returns `409 Conflict`.

### Migration, compatibility, and rollout

- **Legacy replacement `(confirmed)`:** During the implementation stage, delete `outputs/EPMCDMETST-68518/src/leave_rejection/` and create the new `shared/`, `server/`, and `client/` packages under `outputs/EPMCDMETST-68518/src/`.
- **Data initialization & reset `(inferred)`:** `server/data/store.json` is auto-created from `seedData.ts` on first server start. Provide an `npm run reset-data` script in `src/package.json` to restore deterministic seed data for repeatable manual demos.
- **Feature flags:** None required; this is a standalone workspace deliverable with no production phased rollout `(inferred)`.
- **Local developer workflow `(inferred)`:**
  - `npm install` (from `outputs/EPMCDMETST-68518/src/`)
  - `npm run dev` (starts Express on `http://localhost:3001` and Vite on `http://localhost:5173` with `/api` proxy)
  - `npm test` (runs backend unit/integration tests and frontend component tests)

---

## Open questions

1. **Comment trimming and 500-character limit calculation `(assumption — pending answer)`:** This design proposes trimming leading/trailing whitespace **before** checking the 500-character cap and storing the trimmed string (so `"  hello  "` stores `"hello"`, and 499 chars plus 2 surrounding spaces is accepted as 499 chars). Please confirm if this is acceptable, or if the 500-character cap should instead be checked on the **raw** input string before trimming (and whether leading/trailing spaces on non-empty comments should be preserved).
2. **Confirmation toast copy `(assumption — pending answer)`:** This design proposes `"Leave request for <Employee Name> has been rejected."` (e.g., `"Leave request for Carol Davis has been rejected."`). Please confirm if you prefer a shorter fixed message such as `"Leave request rejected."`.
3. **Manager Dashboard view scope `(assumption — pending answer)`:** This design shows only `Pending` direct-report requests on the Manager Dashboard (matching AC-1 and AC-6, with rejected requests visible in Employee Leave History per AC-8). Confirm that no separate manager "Processed / History" tab is needed.
