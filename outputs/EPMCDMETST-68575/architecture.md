# Architecture — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Requirements:** [requirement-analysis.md](./requirement-analysis.md)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Context and drivers

Managers need to approve pending leave requests for their direct reports from the Manager Dashboard, optionally adding a plain-text comment, while ensuring leave balances are accurately validated and deducted and employees can see the approval decision and audit metadata in their leave history.

Key architectural drivers derived from the story, approved requirements, and user clarifications:

- **Workspace isolation:** All application code and artifacts must live inside `outputs/EPMCDMETST-68575/` without modifying the SDLC pipeline framework.
- **Confirmed technology constraints:** Implemented in **Java** backed by an **embedded H2 or SQLite** relational database.
- **Transactional integrity & concurrency safety:** Transitioning a request from `Pending` to `Approved`, persisting the optional comment plus `approvedBy`/`approvedAt`, and deducting the request's stored numeric duration from the employee's balance for that leave type must happen atomically (AC-3, AC-6, AC-9, AC-14, AC-15).
- **Strict authorization & business rules:** Only the employee's direct manager may approve; self-approval is blocked (AC-12). Approval is blocked when remaining leave balance is less than requested duration (AC-7). Comments are optional plain text up to 500 characters (AC-4, AC-5) and display a placeholder (e.g., `—`) in leave history when omitted.
- **Simplicity:** Deliver the simplest self-contained architecture that satisfies AC-1 through AC-15 without introducing unnecessary distributed infrastructure or out-of-scope features (no rejection workflow, notifications, accrual engine, or external HRIS sync).

## Proposed overview

Adopt a **single-process, layered Java web application** housed entirely within `outputs/EPMCDMETST-68575/`, serving a lightweight browser UI and backed by an embedded relational database (**H2** as the recommended default; SQLite as an alternative).

```text
+-------------------------------------------------------------------------+
|                   Browser (Manager & Employee Views)                    |
|  - Manager Dashboard (Pending Direct-Report Requests + Comment Dialog)  |
|  - Employee Leave History (Approved Status, Comment/Placeholder, Audit) |
+------------------------------------+------------------------------------+
                                     | Local HTTP
+------------------------------------v------------------------------------+
|                  Java Application (Single Process)                      |
|                                                                         |
|  +-----------------------+     +-------------------------------------+  |
|  | Actor Context Resolver|---->|      Web / Controller Layer         |  |
|  | (Session / Role Auth) |     |  (Request Routing, View/JSON, Errors)| |
|  +-----------------------+     +------------------+------------------+  |
|                                                   |                     |
|                                +------------------v------------------+  |
|                                |       Leave Approval Service        |  |
|                                |  - Direct-report & self-approval    |  |
|                                |    authorization                    |  |
|                                |  - Comment validation (plain, <=500)|  |
|                                |  - Balance check & atomic approval  |  |
|                                |  - Pending & history read queries   |  |
|                                +------------------+------------------+  |
|                                                   | Transaction         |
|                                +------------------v------------------+  |
|                                |     Data Access / Repository Layer  |  |
|                                |  - Parameterized SQL / JDBC         |  |
|                                |  - Row locking / guarded transition |  |
|                                +------------------+------------------+  |
|                                                   |                     |
|  +-----------------------+     +------------------v------------------+  |
|  | Schema & Seed Loader  |---->|  Embedded Relational DB (H2/SQLite) |  |
|  +-----------------------+     |  (Employees, Balances, Requests)    |  |
|                                +-------------------------------------+  |
+-------------------------------------------------------------------------+
```

This keeps frontend delivery, business logic, transaction management, and relational persistence in one cohesive deployable unit with zero external runtime dependencies.

## Components and responsibilities

| Component | Responsibility |
|-----------|----------------|
| **Web UI (Manager Dashboard & Employee Leave History)** | Renders the Manager Dashboard pending requests list for direct reports with an `Approve` action per item (AC-1), the optional comment confirmation dialog with Cancel/Confirm (AC-2, AC-13), success confirmation and error feedback (AC-7, AC-11, AC-14), and immediate removal of approved requests from the pending list (AC-8). Renders the Employee Leave History view with `Approved` status, plain-text comment (or placeholder such as `—` when omitted), `approvedBy`, and `approvedAt` (AC-10). |
| **Actor Context Resolver** `(assumption)` | Identifies the acting user (manager or employee) for each request behind an internal abstraction. In standalone mode, supports switching between seeded manager/employee identities for local verification without coupling business logic to a specific authentication provider. |
| **Web / Controller Layer** | Serves the UI assets and handles HTTP interactions for listing pending direct-report requests, approving a request, and reading employee leave history. Translates domain outcomes (validation errors, authorization denials, insufficient balance, stale status) into user-friendly responses; holds no business or transactional logic. |
| **Leave Approval Service** | Owns the core domain rules and defines the ACID transaction boundary (AC-15). Enforces direct-report-only authorization and blocks self-approval (AC-12); validates and normalizes optional plain-text comments (max 500 chars; blank treated as omitted) (AC-4, AC-5); verifies `Pending` state (AC-14) and sufficient balance for the leave type (AC-7); and atomically updates status to `Approved`, records `approvedBy` and `approvedAt`, persists the comment, and deducts the stored numeric duration from the employee's leave balance (AC-3, AC-6, AC-9). |
| **Data Access / Repository Layer** | Encapsulates relational reads and writes for employees (including manager–direct-report relationships), leave requests, and leave balances. Enforces concurrency protection (row-level locking and/or conditional `Pending -> Approved` state guard) so concurrent approvals cannot double-deduct balances (AC-14, AC-15). |
| **Embedded Database (H2 / SQLite)** | Durable relational store for employee hierarchy, leave balances by leave type, and leave requests with numeric duration and approval audit fields. Supports ACID transactions and isolated in-memory execution for automated tests. |
| **Schema & Seed Initializer** `(assumption)` | Initializes database tables on startup and populates realistic sample data (managers, direct reports, leave balances, and pending/historical leave requests) so the standalone workspace is immediately runnable and testable. |

## Data flow

### 1. View Manager Dashboard (Pending Requests)
1. Manager opens the Manager Dashboard in the browser.
2. **Actor Context Resolver** identifies the acting manager; **Web / Controller Layer** delegates to **Leave Approval Service**.
3. **Leave Approval Service** queries **Data Access Layer** for leave requests with status `Pending` belonging exclusively to employees whose manager is the acting manager (never returning the manager's own requests).
4. **Web UI** displays each pending request with an `Approve` button.

### 2. Approve Leave Request
1. Manager clicks `Approve` on a pending request; **Web UI** opens the optional comment dialog.
   - **Cancel path (AC-13):** Manager cancels or dismisses the dialog; no request is sent to the backend and all data remains unchanged.
2. **Confirm path:** Manager optionally enters a plain-text comment and confirms. **Web UI** submits the approval request to the **Web / Controller Layer**.
3. **Actor Context Resolver** supplies the authenticated/acting manager identity; **Web / Controller Layer** invokes **Leave Approval Service**.
4. **Leave Approval Service** executes the following inside a **single ACID database transaction**:
   1. Loads the leave request, the requesting employee's reporting relationship, and the employee's leave balance for the matching leave type (acquiring a concurrency guard/lock on the request and balance records).
   2. **Authorization check:** Verifies the acting user is the employee's direct manager and is not the requesting employee (blocks non-managers, managers of other teams, and self-approval).
   3. **Comment validation:** Trims leading/trailing whitespace `(inferred)`; treats empty/whitespace-only input as omitted; rejects inputs exceeding 500 characters or violating plain-text constraints.
   4. **State check:** Verifies the request is still `Pending`; rejects already-approved or non-pending requests to prevent double deduction.
   5. **Balance check:** Verifies remaining balance for the leave type is `>=` the request's stored numeric duration; rejects with an insufficient-balance error otherwise.
   6. **Atomic mutation:** Updates request status to `Approved`, stores the optional comment (or null/empty when omitted), records `approvedBy` and `approvedAt` (UTC), and deducts the request's numeric duration from the employee's leave balance for that leave type.
   7. Commits the transaction (any failure rolls back all changes).
5. On success, **Web UI** removes the approved request from the pending list and shows a success confirmation message. On failure, **Web UI** keeps the state consistent and displays the corresponding error message.

### 3. View Employee Leave History
1. Employee opens the Employee Leave History view.
2. **Actor Context Resolver** identifies the viewing employee; **Web / Controller Layer** calls **Leave Approval Service** to fetch that employee's leave requests (including approver display info and audit timestamps).
3. **Web UI** renders each request's status (`Approved`, etc.), `approvedBy`, `approvedAt`, and manager comment—strictly escaped as plain text, displaying a placeholder (e.g., `—`) when no comment was provided.

## Integration points

| Integration Point | Direction / Nature | Notes |
|-------------------|--------------------|-------|
| **Browser UI <-> Java Backend** | Internal HTTP boundary (single host/port) | Serves UI views/assets and exchanges dashboard, approval, and history data. Exact routes and payload schemas are deferred to Technical Design. |
| **Java Backend <-> Embedded DB (H2 / SQLite)** | Local JDBC connection | Managed transactionally within the JVM process; uses a local database file for persistent runs and an in-memory instance for tests. |
| **Actor Context Resolver <-> Identity Source** `(assumption)` | Internal abstraction boundary | Backed by seeded identities / role switcher in standalone mode; designed to plug into enterprise SSO/session middleware if integrated into a larger HR platform later. |
| **External Systems (Out of Scope)** | None | Per confirmed requirements, there is no integration with email/Slack/push notifications, external HRIS/payroll systems, or holiday/date-calculation engines. |

## NFR considerations

- **Security:**
  - Enforce manager direct-report authorization and self-approval prevention strictly on the server side—never rely on UI button visibility or client-supplied actor IDs.
  - Treat manager comments strictly as plain text: validate character length (<= 500) and plain-text rules server-side, and always HTML-escape output in the Employee Leave History UI to prevent stored XSS.
  - Use parameterized queries exclusively in the data access layer to prevent SQL injection.
  - Keep all secrets out of code and artifacts; an embedded database requires no external credentials.
- **Reliability & Data Integrity:**
  - Execute status change, comment/audit persistence, and balance deduction inside one ACID transaction so partial updates cannot occur (AC-15).
  - Prevent concurrent double-approval / double-deduction races using database-enforced concurrency control (row-level locking and/or conditional `Pending -> Approved` update) (AC-14).
  - Represent leave durations and balances using exact fixed-point decimal arithmetic (e.g., SQL `DECIMAL` and Java `BigDecimal`) rather than binary floating point to avoid rounding drift `(inferred)`.
- **Performance:**
  - Co-located embedded database and lightweight single-process runtime provide low-latency responses for dashboard loads, approvals, and history queries.
  - Index lookups on manager reporting relationships, leave request status, and `(employee, leave_type)` balances to keep reads and updates fast as history grows.
- **Observability:**
  - Emit structured application logs for approval outcomes (approved, authorization denied, insufficient balance, validation error, stale-state conflict, unexpected failure) with request ID and actor ID—never logging secrets or unnecessary sensitive data.
  - Persist `approvedBy` and `approvedAt` on approved records as a durable audit trail surfaced in employee leave history.
- **Testability:**
  - Layered boundaries (Controller -> Service -> Repository) allow fast unit tests for authorization, comment validation, and balance checks alongside integration and concurrency tests against an ephemeral embedded database.

## Trade-offs

| Decision | Chosen Direction | Alternative Considered | Rationale & Trade-offs |
|----------|------------------|------------------------|------------------------|
| **Application topology** | Single-process layered Java web app | Separate frontend build service + backend microservice | Minimizes operational and build complexity inside `outputs/EPMCDMETST-68575/` while meeting all UI and transactional requirements. Less suited for independently deployed frontend/backend teams, which is unnecessary here. |
| **Embedded database engine** | Embedded **H2** `(assumption)` | Embedded **SQLite** | Both satisfy the clarified persistence requirement. H2 is pure Java (no OS-specific native libraries), supports `DECIMAL` precision natively, and provides row-level locking (`SELECT ... FOR UPDATE`) for clean concurrent approval handling. SQLite offers a ubiquitous single-file DB format with lower memory overhead but relies on native JNI drivers and coarser database-level write locking. Keeping SQL standard via JDBC preserves portability between the two. |
| **UI interaction model** | Lightweight static HTML/CSS/vanilla JS served by the Java app `(assumption)` | Full server-side page reloads or heavy JS SPA framework (React/Angular) | Enables smooth modal comment dialogs, instant pending-list removal, and clear inline confirmation/error banners without introducing a Node.js toolchain. Heavy SPA frameworks add unneeded build complexity for two views. |
| **Concurrency control** | Transactional row locking + conditional `Pending` state check | Optimistic locking only (retry loop) or application-level `synchronized` lock | Database-level transactional locking guarantees atomicity and prevents double deduction across concurrent HTTP threads without brittle in-memory locks; remains compatible with optimistic versioning if scaled to multiple instances later. |
| **Authentication in standalone workspace** | Pluggable Actor Context Resolver with seeded local user switcher `(assumption)` | Hardcoded single user or full username/password auth subsystem | Lets reviewers verify direct-report approval, cross-team denial, self-approval blocking, and Employee Leave History end-to-end without building an out-of-scope auth system. Requires swapping the resolver if deployed behind corporate SSO. |

## Open questions

The following items are unresolved and carried forward into Technical Design with explicit assumptions so work is not blocked:

1. **Embedded database choice `(assumption)`:** Both embedded H2 and SQLite are permitted by clarifications; this architecture assumes **embedded H2** (file-backed for runtime, in-memory for tests). Technical Design should confirm H2 or switch to SQLite if preferred.
2. **Java web stack & build tool `(assumption)`:** Assumes a standard Java build (Maven or Gradle) with a lightweight embedded HTTP framework (e.g., Spring Boot or Javalin / JDK HTTP server). Technical Design should select the exact framework and target JDK version based on the local toolchain.
3. **Standalone user/role switching UX `(assumption)`:** Assumes a lightweight header/session user switcher over seeded managers and employees to exercise authorization and history views locally without an external IdP.
4. **UI presentation details `(assumption)`:** Assumes an accessible modal dialog for optional comments (supporting Cancel and Escape dismissal), a banner/toast confirmation message on approval, and `—` as the empty-comment placeholder in Employee Leave History.
5. **`approvedBy` representation `(assumption)`:** Assumes `approvedBy` persists the approving manager's stable user identifier (and resolves the manager's display name for readability in Employee Leave History).
