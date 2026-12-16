# Architecture — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md)

## Context and drivers

Jira story `EPMCDMETST-68518` (**Manager Dashboard - Rejecting Leave Request**) enables managers to reject pending leave requests submitted by their direct reports, attach an optional explanation comment, remove the processed request from the pending queue, and make the `Rejected` status and comment visible to the employee while keeping the employee's leave balance untouched.

Key architectural drivers derived from the story and user clarifications:

- **Target stack `(confirmed)`:** React/TypeScript frontend paired with a Node/Express backend, built entirely inside the isolated workspace `outputs/EPMCDMETST-68518/`.
- **Scoped authorization with role simulation `(confirmed)`:** Managers may reject only leave requests belonging to their direct reports. Role switching between managers and employees is simulated via a UI user/role switcher rather than a full identity provider.
- **Validation and domain invariants `(confirmed)`:**
  - Optional rejection comment up to 500 characters; omitted or whitespace-only input is stored as `null`.
  - Leave balance is deducted only on approval; rejection must never alter the employee's leave balance.
  - Audit fields `rejectedBy` and `rejectedAt` must be persisted on rejection.
- **Stale and concurrent state protection `(confirmed)`:** The UI disables the `Reject` button whenever a request is no longer `Pending`, and the backend enforces the `Pending -> Rejected` transition by returning `409 Conflict` for any non-`Pending` rejection attempt, prompting the UI to refresh the pending list.
- **End-to-end verifiability `(confirmed)`:** A minimal Employee Leave History view is included so AC-8 (employee viewing `Rejected` status and manager comment) can be verified end-to-end without external systems.
- **Bounded scope `(confirmed)`:** Email and in-app notifications, leave approval, request creation/cancellation, and external HRIS/payroll integrations are out of scope.

## Proposed overview

The system follows a straightforward **two-tier client-server architecture** `(confirmed)` with a clean layered backend `(inferred)`, all housed under `outputs/EPMCDMETST-68518/src/`:

- **Frontend (React + TypeScript SPA):** Renders the Manager Dashboard (pending direct-report requests), the Reject Leave Dialog, the minimal Employee Leave History view, and a persistent User/Role Switcher bar. Communicates with the backend over a local JSON HTTP API and passes the active simulated user identity on each request `(inferred)`.
- **Backend (Node.js + Express + TypeScript):** Exposes HTTP routes protected by a simulated actor-context middleware, delegates all business rules to a dedicated Service layer, and persists state through a Repository interface `(inferred)`.
- **Persistence (JSON-file-backed Repository with In-Memory Test Adapter) `(inferred)`:** A lightweight local JSON file store (seeded with deterministic sample managers, direct reports, leave balances, and leave requests on first run) sits behind a repository interface. Automated tests can swap in an in-memory implementation or an isolated temporary file without touching production-like seed data.

```text
+-------------------------------------------------------------------+
|               Browser — React / TypeScript SPA                    |
|                                                                   |
|  +-------------------------+   +-------------------------------+  |
|  |   User / Role Switcher  |   |   Notifications / Toast Bar   |  |
|  +------------+------------+   +---------------+---------------+  |
|               |                                ^                  |
|               v                                |                  |
|  +-------------------------+   +---------------+---------------+  |
|  |    Manager Dashboard    |-->|     Reject Leave Dialog       |  |
|  | (Pending Direct Reports)|   | (Optional Comment <= 500 ch)  |  |
|  +------------+------------+   +---------------+---------------+  |
|               |                                |                  |
|  +------------+------------+                   |                  |
|  | Employee Leave History  |                   |                  |
|  | (Status, Comment, Bal.) |                   |                  |
|  +------------+------------+                   |                  |
|               +---------------+----------------+                  |
|                               v                                   |
|                   Frontend API Client (HTTP/JSON)                 |
+-------------------------------+-----------------------------------+
                                | HTTP (includes simulated actor ID)
                                v
+-------------------------------------------------------------------+
|               Backend — Node.js / Express Service                 |
|                                                                   |
|  +-------------------------------------------------------------+  |
|  | Express App & Middleware (JSON parser, logging, error mwr)  |  |
|  +------------------------------+------------------------------+  |
|                                 v                                 |
|  +-------------------------------------------------------------+  |
|  |     Simulated Auth / Role Context Middleware                |  |
|  +------------------------------+------------------------------+  |
|                                 v                                 |
|  +-------------------------------------------------------------+  |
|  |     HTTP Route Handlers (Users, Manager & Employee Leave)   |  |
|  +------------------------------+------------------------------+  |
|                                 v                                 |
|  +-------------------------------------------------------------+  |
|  |     Leave Request Service (AuthZ, Validation, Transitions,  |  |
|  |     Comment Normalization, Audit Stamping, Balance Guard)   |  |
|  +------------------------------+------------------------------+  |
|                                 v                                 |
|  +-------------------------------------------------------------+  |
|  |     Repository Interface  --->  JSON File Store (runtime)   |  |
|  |                            \->  In-Memory Store (tests)     |  |
|  +-------------------------------------------------------------+  |
+-------------------------------------------------------------------+
```

> **Note on stage boundary:** Specific endpoint URLs, request/response payload schemas, and TypeScript interface definitions are intentionally deferred to the Technical Design stage (`./design.md`).

## Components and responsibilities

| Component | Layer | Responsibility | Status |
|-----------|-------|----------------|--------|
| **App Shell & User/Role Switcher** | Frontend | Hosts top-level navigation and lets the user switch between seeded manager and employee personas; stores the active actor context and selects the appropriate view (Manager Dashboard vs Employee Leave History). | `(confirmed)` |
| **Manager Dashboard** | Frontend | Displays the active manager's pending direct-report leave requests with a `Reject` action per row; disables `Reject` for any non-`Pending` item; removes rejected rows on success; triggers list refresh on `409 Conflict`; displays confirmation and error feedback. | `(confirmed)` |
| **Reject Leave Dialog** | Frontend | Modal opened when clicking `Reject`; captures an optional comment (enforcing the 500-character limit with remaining-count feedback `(inferred)`); supports confirm and cancel/dismiss actions (cancel makes no state change); prevents double-submission while a request is in flight `(inferred)`. | `(confirmed)` / `(inferred)` |
| **Employee Leave History View** | Frontend | Minimal view for the active employee showing their leave requests, current status (including `Rejected`), saved manager comment (safely escaped by React), and current leave balance to confirm balance remained unchanged. | `(confirmed)` |
| **Frontend API Client** | Frontend | Centralizes HTTP calls to the Express backend, attaches the simulated actor identifier, and normalizes structured API error responses (including `400`, `403`, and `409 Conflict`) for UI components. | `(inferred)` |
| **Express Server & Core Middleware** | Backend | Configures JSON body parsing, request/response logging, CORS/dev-proxy support, and centralized error-to-HTTP-status mapping. | `(inferred)` |
| **Simulated Auth / Role Context Middleware** | Backend | Reads the simulated active user identifier from incoming requests, resolves the user record and role (`manager` or `employee`) via the repository, and attaches the verified actor context to the request; rejects unknown or missing actors. | `(confirmed)` / `(inferred)` |
| **Route Handlers (Controllers)** | Backend | Thin HTTP boundary for listing personas (for the switcher), listing pending direct-report requests, rejecting a leave request, and listing an employee's leave history and balance; delegates all rules to the service layer. | `(inferred)` |
| **Leave Request Service** | Backend | Enforces all domain rules: verifies acting user is the direct manager of the requesting employee; validates comment length (<= 500 chars) and normalizes whitespace-only comments to `null`; guards `Pending -> Rejected` transitions (raising a Conflict error for non-`Pending` states); stamps `rejectedBy` and `rejectedAt`; guarantees employee leave balance is untouched. | `(confirmed)` |
| **Repository Layer & Persistence Store** | Backend | Abstracts persistence behind a repository interface for users, leave requests, and leave balances. Uses a JSON-file-backed store (with atomic write serialization and seed initialization) for runtime durability and an in-memory implementation for deterministic automated tests. | `(inferred)` |

## Data flow

### 1. Listing pending direct-report requests (Manager Dashboard)

1. The user selects a **Manager** persona in the **User/Role Switcher** `(confirmed)`.
2. **Manager Dashboard** calls the **Frontend API Client** to request pending leave requests for the active actor.
3. **Simulated Auth / Role Context Middleware** resolves the active actor and confirms the manager role `(inferred)`.
4. **Leave Request Service** queries the **Repository** for leave requests where the requesting employee's `managerId` matches the active manager's ID and status is `Pending` `(confirmed)`.
5. The backend returns the scoped pending list; **Manager Dashboard** renders each row with a `Reject` button enabled only when status is `Pending` `(confirmed)`.

### 2. Opening and cancelling the Reject dialog

1. The manager clicks `Reject` on a `Pending` leave request row `(confirmed)`.
2. **Manager Dashboard** opens **Reject Leave Dialog** bound to the selected request, with an empty optional comment field `(confirmed)`.
3. If the manager clicks Cancel or dismisses the dialog, the dialog closes locally with no backend call, leaving the request `Pending` and still visible in the list `(inferred)`.

### 3. Submitting a rejection (happy path)

1. The manager optionally enters a comment (0–500 characters; whitespace-only allowed and treated as no comment) and clicks Confirm `(confirmed)`.
2. **Reject Leave Dialog** disables the submit control to prevent double-submission `(inferred)` and invokes the **Frontend API Client**.
3. **Simulated Auth / Role Context Middleware** resolves the acting manager.
4. **Leave Request Service** executes the rejection workflow inside a serialized operation `(inferred)`:
   - Loads the target leave request and the requesting employee.
   - Verifies the acting user is a manager and is the employee's direct manager (returns `403 Forbidden` otherwise) `(confirmed)`.
   - Verifies the request status is `Pending` (returns `409 Conflict` otherwise) `(confirmed)`.
   - Validates comment length <= 500 characters (returns `400 Bad Request` if exceeded) and normalizes omitted or whitespace-only comments to `null` `(confirmed)`.
   - Updates status to `Rejected`, saves the normalized comment, records `rejectedBy` (acting manager ID) and `rejectedAt` (UTC timestamp), and **does not modify** the employee's leave balance `(confirmed)`.
   - Persists the updated leave request through the **Repository**.
5. On `200 OK`, **Manager Dashboard** closes the dialog, removes the rejected request from the pending list, and displays a success confirmation message `(confirmed)`.

### 4. Stale or invalid state handling (`409 Conflict`)

1. **Proactive UI guard `(confirmed)`:** If a rendered leave request is known to be non-`Pending` (e.g., `Approved`, `Rejected`, or `Cancelled`), its `Reject` button is disabled in the UI so the manager cannot initiate a rejection.
2. **Reactive server guard `(confirmed)`:** If the UI holds stale data (e.g., the request changed status in another browser tab or via a concurrent call) and submits a rejection for a non-`Pending` request, **Leave Request Service** detects the invalid transition, leaves state and balance unmodified, and returns **`409 Conflict`**.
3. **UI recovery `(confirmed)`:** On receiving `409 Conflict`, **Manager Dashboard** closes the dialog, surfaces a clear message explaining that the request is no longer pending, and automatically refreshes the pending list from the backend so the stale row is removed/reconciled.

### 5. Viewing Employee Leave History (AC-8)

1. The user switches to an **Employee** persona in the **User/Role Switcher** `(confirmed)`.
2. **Employee Leave History View** fetches that employee's leave requests and leave balance via the **Frontend API Client**.
3. **Leave Request Service** verifies the active actor and scopes the query to the active employee's own records `(inferred)`.
4. **Employee Leave History View** displays each request's dates, type, `Rejected` status, saved manager comment (rendered as plain escaped text when non-`null`, or an explicit empty/none indicator when `null`), and the employee's unchanged leave balance `(confirmed)`.

## Integration points

- **External integrations: None `(confirmed)`.**
  - No external HRIS, payroll, or leave-accrual systems.
  - No email, SMS, Slack, or in-app notification providers (explicitly out of scope `(confirmed)`).
  - No external identity provider (SSO/OAuth/LDAP); role switching is simulated locally `(confirmed)`.
  - No external database server required `(inferred)`.
- **Internal boundaries `(inferred)`:**
  - **Frontend SPA <-> Backend API:** Local HTTP/JSON communication (proxied during development or served cleanly from the workspace).
  - **Backend Repository <-> Local JSON File Store:** Local filesystem read/write inside the story workspace runtime data path, abstracted behind a repository interface.

## NFR considerations

| Area | Architectural approach | Status |
|------|------------------------|--------|
| **Security & Authorization** | All authorization checks (actor must be a manager and the direct manager of the requesting employee; employees can only view their own history) are enforced on the **backend service layer**, never relying solely on UI filtering or hidden buttons. Manager comments are rendered via React's default text escaping (no `dangerouslySetInnerHTML`) to prevent XSS. No credentials or `.env` secrets are used or logged. | `(confirmed)` / `(inferred)` |
| **Input Validation & Data Integrity** | The 500-character comment limit is enforced in both the React dialog (immediate user feedback) and the Express service layer (authoritative `400 Bad Request`). Whitespace-only strings are normalized to `null` server-side so direct API callers obey the same rule as the UI. Leave balance storage is kept separate from rejection mutation paths so rejection cannot accidentally deduct balance. | `(confirmed)` / `(inferred)` |
| **Concurrency & Reliability** | Backend enforces an explicit `Pending -> Rejected` state guard returning `409 Conflict` for non-`Pending` requests. Repository mutations are serialized via an in-process async mutex/queue so concurrent Node requests cannot interleave read-modify-write cycles on the JSON store. The UI disables the dialog confirm button while submission is in flight to prevent accidental double-submits, and keeps the pending row intact on non-`409` transient failures. | `(confirmed)` / `(inferred)` |
| **Auditability** | Every successful rejection atomically persists `rejectedBy` (acting manager identifier) and `rejectedAt` (UTC ISO-8601 timestamp) alongside the status transition. | `(confirmed)` |
| **Observability** | Backend logs structured events for incoming requests and key domain outcomes (rejection succeeded with request ID and acting manager ID, authorization denied, `409 Conflict` detected, validation errors) using standard stdout logging, without logging secrets or unnecessary sensitive payloads. | `(inferred)` |
| **Performance** | Local single-node Express service with a small dataset satisfies interactive UI response times well under typical thresholds (< 100 ms locally) without caching layers. | `(inferred)` |
| **Testability** | Separating routes, service logic, and repository behind interfaces allows: (1) fast unit tests of domain rules (authz, 500-char limit, whitespace normalization, balance invariance, `409` guard) using an in-memory repository; (2) Express API integration tests verifying HTTP status codes (`200`, `400`, `403`, `409`); and (3) end-to-end UI tests covering all acceptance criteria (`AC-1` through `AC-13`) using the simulated role switcher. | `(inferred)` |

## Trade-offs

| Decision | Chosen option | Alternatives considered | Rationale & trade-offs |
|----------|---------------|-------------------------|------------------------|
| **Persistence mechanism `(inferred)`** | **JSON-file-backed store behind a Repository interface** (plus an in-memory implementation for unit tests) | Pure in-memory store; SQLite; PostgreSQL | **Why:** Zero external services and no native C++ bindings (avoids cross-platform/Windows build friction with SQLite), yet retains state across server restarts during manual walkthroughs and is human-inspectable. Behind a Repository interface, migrating to a relational database later is isolated to one adapter. **Trade-off:** Suitable only for single-process, low-concurrency workloads; requires an in-process write lock and atomic file writes (write-temp + rename) to prevent file corruption. |
| **Authentication simulation `(confirmed)`** | **UI User/Role Switcher passing simulated actor ID to backend middleware** | Full JWT/session login flow; hardcoded single manager | **Why:** Satisfies direct-report authorization testing and manager-to-employee end-to-end verification (AC-8, AC-11) with minimal complexity. **Trade-off:** Not suitable for production without replacing the simulated middleware with real authentication (the middleware boundary is isolated specifically so real auth can drop in later). |
| **Stale state protection `(confirmed)`** | **Dual guard: disabled `Reject` button in UI + `409 Conflict` on backend with UI list refresh** | UI-only disabling; silent idempotent `200 OK` on already-rejected requests | **Why:** UI disabling provides immediate clarity when state is already known to be stale, while `409 Conflict` guarantees correctness under multi-tab or direct API race conditions without silently succeeding when a request was actually approved or cancelled. **Trade-off:** Adds a small amount of client refresh handling on `409`, which is well worth the data-integrity guarantee. |
| **Application packaging `(inferred)`** | **Two clearly separated folders (`client/` and `server/`) under `outputs/EPMCDMETST-68518/src/`** | Server-rendered HTML templates; separate repositories | **Why:** Matches the confirmed React/TypeScript + Node/Express stack while keeping everything self-contained inside the story workspace. **Trade-off:** Requires running both frontend and backend (or building frontend assets to be served by Express) during local verification; scripts will keep startup simple. |

## Risks and open items for design

- **Existing files in workspace `(inferred)`:** `outputs/EPMCDMETST-68518/src/` currently contains earlier prototype files (`leave_rejection/`). During technical design and implementation planning, confirm whether the new React/TypeScript + Node/Express code should replace or sit cleanly alongside them.
- **Character counting semantics `(inferred)`:** Confirm in Technical Design whether the 500-character limit applies to the trimmed string or raw input (e.g., 498 characters plus leading/trailing spaces) and whether leading/trailing whitespace is trimmed on non-empty comments.
- **UI copy & optional manager history `(inferred)`:** Standardize exact toast copy (e.g., `"Leave request rejected"`) and confirm whether managers only see pending requests (sufficient for all ACs) without an extra processed-requests tab.
