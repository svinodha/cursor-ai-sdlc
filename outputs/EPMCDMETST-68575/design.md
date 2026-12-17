# Design — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Requirements:** [requirement-analysis.md](./requirement-analysis.md)  
**Architecture:** [architecture.md](./architecture.md)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Design overview

This document specifies the concrete technical design for the **Manager Dashboard — Approving Leave Request** feature, implemented as a self-contained **Java 21 / Spring Boot 3.4.x** web application (built with **Maven**) backed by an **embedded H2** relational database, residing entirely under `outputs/EPMCDMETST-68575/`.

### Confirmed decisions applied

| Topic | Confirmed Decision | Source |
|-------|--------------------|--------|
| Stack | Java (21 LTS) with Spring Boot (3.4.x) and Maven | Clarifications / Local toolchain |
| Persistence | Embedded H2 database (file-backed for local runs; in-memory for tests) | Clarifications / Architecture |
| Local actor selection | Seeded users with a simple session-backed user switcher (no external IdP) | Clarifications |
| Authorization | Direct-report-only approval; self-approval explicitly blocked | Clarifications (AC-12) |
| Balance validation | Block approval when remaining balance < requested numeric duration | Clarifications (AC-7) |
| Comment rules | Optional, plain text only, max 500 characters | Clarifications (AC-4, AC-5) |
| Audit metadata | Record `approvedBy` and `approvedAt` (UTC) and display in Employee Leave History | Clarifications (AC-9, AC-10) |
| Empty comment UI | Show a dash placeholder (`—`) in Employee Leave History when no comment was saved | Clarifications (AC-10) |

### Key design choices

- **Spring JDBC (`NamedParameterJdbcTemplate`) over JPA/Hibernate `(assumption)`:** Provides direct, parameterized SQL, predictable `SELECT ... FOR UPDATE` row-level locking, and zero ORM proxy/bytecode overhead.
- **Strict transactional & locking discipline:** Approval executes in a single `@Transactional` service method that locks `leave_requests` first, then `leave_balances` (strict one-way lock order preventing deadlocks), paired with conditional SQL `WHERE` guards so concurrent approvals cannot double-deduct balances (AC-14, AC-15).
- **Exact decimal arithmetic:** Leave durations and balances use SQL `DECIMAL(6,2)` and Java `BigDecimal` `(inferred)` to prevent binary floating-point rounding drift.
- **Lightweight static UI:** Vanilla HTML/CSS/JS served from `src/main/resources/static/` provides the Manager Dashboard, accessible optional-comment modal dialog, Employee Leave History view, and top-bar seeded user switcher without a separate Node.js build pipeline.

---

## Module design

All application code lives under `outputs/EPMCDMETST-68575/app/` `(assumption)` so the Maven project stays cleanly separated from stage Markdown artifacts in `outputs/EPMCDMETST-68575/`.

### Directory & package layout

```text
outputs/EPMCDMETST-68575/
  app/
    pom.xml
    src/
      main/
        java/com/epam/leaveapproval/
          LeaveApprovalApplication.java
          config/
            ActorContextResolver.java          # Interface for resolving acting user
            SessionActorContextResolver.java   # HttpSession-backed local implementation
            SessionCsrfFilter.java             # Synchronizer CSRF token enforcement
            SecurityHeadersFilter.java         # CSP, nosniff, frame denial headers
            SeedDataInitializer.java           # Idempotent startup seed loader
          domain/
            Employee.java                      # Record: id, displayName, email, role, managerId
            EmployeeRole.java                  # Enum: EMPLOYEE, MANAGER
            LeaveType.java                     # Enum: ANNUAL, SICK, PERSONAL
            DurationUnit.java                  # Enum: DAYS, HOURS
            LeaveStatus.java                   # Enum: PENDING, APPROVED, REJECTED, CANCELLED
            LeaveBalance.java                  # Record: employeeId, leaveType, remainingBalance, unit, updatedAt
            LeaveRequest.java                  # Record matching leave_requests table
            CommentValidator.java              # Pure validation & normalization (plain text, <=500)
          exception/
            LeaveApprovalException.java        # Base domain exception with ErrorCode + HTTP status
            ErrorCode.java                     # Stable machine-readable error code enum
            GlobalExceptionHandler.java        # @RestControllerAdvice mapping errors to JSON
          repository/
            EmployeeRepository.java            # Parameterized JDBC queries for employees
            LeaveBalanceRepository.java        # Queries + SELECT ... FOR UPDATE + guarded deduct
            LeaveRequestRepository.java        # Pending/history queries + FOR UPDATE + guarded approve
          service/
            SessionService.java                # User listing & session switching
            LeaveApprovalService.java          # Core transactional approval + read use cases
          web/
            SessionController.java             # /api/users, /api/session, /api/session/switch-user
            ManagerLeaveController.java        # /api/manager/pending-requests, /approve
            EmployeeLeaveController.java       # /api/employee/leave-history
            dto/
              UserSummaryDto.java
              SessionResponseDto.java
              SwitchUserRequestDto.java
              PendingLeaveRequestDto.java
              ApproveLeaveRequestDto.java
              ApprovalResponseDto.java
              LeaveBalanceDto.java
              EmployeeLeaveHistoryResponseDto.java
              LeaveHistoryItemDto.java
              ApiErrorDto.java
        resources/
          application.yml
          schema.sql
          static/
            index.html                         # Single-page shell with Dashboard & History tabs
            css/styles.css
            js/app.js                          # Fetch client, CSRF header injection, DOM rendering
      test/
        java/com/epam/leaveapproval/
          domain/CommentValidatorTest.java
          service/LeaveApprovalServiceUnitTest.java
          service/LeaveApprovalConcurrencyIntegrationTest.java
          web/LeaveApprovalApiIntegrationTest.java
```

### Component responsibilities & boundaries

| Component | Responsibility | Must NOT do |
|-----------|----------------|-------------|
| `web/*Controller` | Route HTTP requests, invoke `ActorContextResolver`, call service methods, return DTOs. | Contain authorization, balance math, or `@Transactional` logic. |
| `SessionActorContextResolver` | Read/write `ACTIVE_USER_ID` in `HttpSession` and resolve the `Employee` record from `EmployeeRepository`. | Trust client-supplied `managerId`/`employeeId` query or body fields for identity. |
| `LeaveApprovalService` | Enforce direct-report authorization, block self-approval, validate comment via `CommentValidator`, execute atomic approval transaction, assemble read views. | Access `HttpServletRequest` or emit raw SQL. |
| `CommentValidator` | Normalize line endings (`\r\n`/`\r` -> `\n`), trim whitespace, convert blank to `null`, enforce `<= 500` chars and plain-text rules. | Perform HTML encoding (output escaping belongs to the UI). |
| `repository/*Repository` | Execute parameterized SQL via `NamedParameterJdbcTemplate`, acquire row locks (`FOR UPDATE`), and enforce conditional update row counts. | Make business decisions beyond SQL constraints. |
| `static/js/app.js` | Render Manager Dashboard, comment modal, confirmation/error banners, Employee Leave History (with `—` empty-comment placeholder), and user switcher. | Use `innerHTML` with server/user data; enforce security exclusively client-side. |

### UI interaction flow (AC-1, AC-2, AC-8, AC-10, AC-11, AC-13)

1. **Top navigation bar:** Displays the app title, tabs (`Manager Dashboard` and `My Leave History`), and a **User Switcher** `<select>` listing seeded users (name + role). Switching users calls `POST /api/session/switch-user` and reloads active tab data.
2. **Manager Dashboard tab:**
   - Fetches `GET /api/manager/pending-requests` and renders a table of direct reports' `PENDING` requests (Employee, Leave Type, Dates, Duration, Current Balance, Submitted At, Action).
   - Each row displays an **`Approve`** button (AC-1).
   - Clicking **`Approve`** opens an accessible `<dialog>` / ARIA modal (`role="dialog"`, `aria-modal="true"`) showing request summary, an optional `<textarea maxlength="500">` for the plain-text comment, a live character counter (`0 / 500`), **`Cancel`**, and **`Confirm Approval`** (AC-2).
   - Clicking **`Cancel`**, pressing **`Escape`**, or clicking the close button dismisses the modal without calling the backend (AC-13).
   - Clicking **`Confirm Approval`** disables the confirm button while in flight, sends `POST /api/manager/leave-requests/{id}/approve` with `X-CSRF-Token`, and:
     - On `200 OK`: closes modal, removes the approved row from the pending list (AC-8), and displays a dismissible success confirmation banner (`role="status"`) (AC-11).
     - On `400` / `403` / `409` / `422`: displays an inline error alert (`role="alert"`) inside the modal (for `400` comment validation so the manager can edit) or at the dashboard level (for `409` stale state, also refreshing the pending list; and for `422` insufficient balance).
3. **My Leave History tab:**
   - Fetches `GET /api/employee/leave-history`, displaying current leave balances by type and a history table (Leave Type, Dates, Duration, Status badge, Manager Comment, Approved By, Approved At).
   - When `managerComment` is `null` or empty, renders `—` (em-dash placeholder) `(confirmed)`.
   - All text values are inserted strictly via `element.textContent` (never `innerHTML`).

---

## APIs and interfaces

All API routes are under `/api/**`, consume and produce `application/json; charset=UTF-8`, and identify the acting user exclusively from the server-side `HttpSession`.

### Endpoint summary

| Method | Path | Purpose | CSRF Required | Success Status |
|--------|------|---------|---------------|----------------|
| `GET` | `/api/users` | List all seeded users for the local user switcher | No | `200 OK` |
| `GET` | `/api/session` | Get current acting user, role capabilities, and CSRF token | No | `200 OK` |
| `POST` | `/api/session/switch-user` | Switch active session user for local testing | Yes | `200 OK` |
| `GET` | `/api/manager/pending-requests` | List `PENDING` leave requests for the acting manager's direct reports | No | `200 OK` |
| `POST` | `/api/manager/leave-requests/{requestId}/approve` | Atomically approve a direct report's pending leave request | Yes | `200 OK` |
| `GET` | `/api/employee/leave-history` | List the acting employee's leave history and current balances | No | `200 OK` |

### Detailed endpoint contracts

#### 1. `GET /api/users`

Returns seeded users sorted by role (`MANAGER` first) then `displayName`.

**Response (`200 OK`):**
```json
{
  "users": [
    {
      "id": "mgr-alice",
      "displayName": "Alice Morgan",
      "email": "alice.morgan@example.com",
      "role": "MANAGER",
      "managerId": "mgr-david"
    }
  ]
}
```

#### 2. `GET /api/session`

Returns the active session user (initializing to default seeded manager `mgr-alice` `(assumption)` on first visit if session has no active user) and the session's synchronizer CSRF token.

**Response (`200 OK`):**
```json
{
  "currentUser": {
    "id": "mgr-alice",
    "displayName": "Alice Morgan",
    "email": "alice.morgan@example.com",
    "role": "MANAGER",
    "managerId": "mgr-david"
  },
  "hasDirectReports": true,
  "csrfToken": "9f8c...base64url..."
}
```

#### 3. `POST /api/session/switch-user`

Switches the acting user stored in `HttpSession`. Requires header `X-CSRF-Token`.

**Request body:**
```json
{
  "userId": "emp-bob"
}
```

**Response (`200 OK`):** Same shape as `GET /api/session` reflecting the newly active user.  
**Errors:** `400 VALIDATION_ERROR` (blank `userId`), `403 CSRF_TOKEN_INVALID`, `404 USER_NOT_FOUND` (unknown `userId`).

#### 4. `GET /api/manager/pending-requests`

Returns `PENDING` leave requests belonging strictly to employees whose `manager_id` equals the acting session user's `id` (and never the acting user's own requests). Ordered by `submitted_at ASC, id ASC`.

**Response (`200 OK`):**
```json
{
  "managerId": "mgr-alice",
  "requests": [
    {
      "id": 101,
      "employeeId": "emp-bob",
      "employeeName": "Bob Chen",
      "leaveType": "ANNUAL",
      "startDate": "2026-12-21",
      "endDate": "2026-12-23",
      "duration": 3.00,
      "durationUnit": "DAYS",
      "status": "PENDING",
      "submittedAt": "2026-12-10T09:00:00Z",
      "currentBalance": 12.00
    }
  ]
}
```
*Note:* If the acting user has no direct reports, returns `200 OK` with `"requests": []`.  
**Errors:** `401 UNAUTHORIZED` (if session actor cannot be resolved).

#### 5. `POST /api/manager/leave-requests/{requestId}/approve`

Atomically validates authorization, comment, pending state, and balance, transitions the request to `APPROVED`, persists `managerComment`, `approvedBy`, and `approvedAt` (UTC), and deducts `duration` from the employee's matching leave balance. Requires header `X-CSRF-Token`.

**Path parameter:** `requestId` (`Long`, positive integer).  
**Request body (optional; `{}` or `{"comment": null}` valid):**
```json
{
  "comment": "Approved. Enjoy your time off!"
}
```

**Response (`200 OK`):**
```json
{
  "message": "Leave request #101 for Bob Chen has been approved.",
  "request": {
    "id": 101,
    "employeeId": "emp-bob",
    "employeeName": "Bob Chen",
    "leaveType": "ANNUAL",
    "startDate": "2026-12-21",
    "endDate": "2026-12-23",
    "duration": 3.00,
    "durationUnit": "DAYS",
    "status": "APPROVED",
    "submittedAt": "2026-12-10T09:00:00Z",
    "managerComment": "Approved. Enjoy your time off!",
    "approvedBy": "mgr-alice",
    "approvedByName": "Alice Morgan",
    "approvedAt": "2026-12-16T12:25:00Z"
  },
  "updatedBalance": {
    "leaveType": "ANNUAL",
    "remainingBalance": 9.00,
    "unit": "DAYS"
  }
}
```
*Note:* When no comment was supplied (or comment was blank/whitespace-only), `"managerComment"` is `null`.

#### 6. `GET /api/employee/leave-history`

Returns all leave requests for the acting session user (`employee_id = currentUser.id`), ordered by `submitted_at DESC, id DESC`, along with the employee's current leave balances.

**Response (`200 OK`):**
```json
{
  "employeeId": "emp-bob",
  "employeeName": "Bob Chen",
  "balances": [
    {
      "leaveType": "ANNUAL",
      "remainingBalance": 9.00,
      "unit": "DAYS"
    },
    {
      "leaveType": "SICK",
      "remainingBalance": 5.00,
      "unit": "DAYS"
    }
  ],
  "history": [
    {
      "id": 107,
      "leaveType": "ANNUAL",
      "startDate": "2026-11-18",
      "endDate": "2026-11-19",
      "duration": 2.00,
      "durationUnit": "DAYS",
      "status": "APPROVED",
      "submittedAt": "2026-11-01T10:00:00Z",
      "managerComment": "Enjoy your vacation!",
      "approvedBy": "mgr-alice",
      "approvedByName": "Alice Morgan",
      "approvedAt": "2026-11-10T14:30:00Z"
    },
    {
      "id": 108,
      "leaveType": "SICK",
      "startDate": "2026-10-06",
      "endDate": "2026-10-06",
      "duration": 1.00,
      "durationUnit": "DAYS",
      "status": "APPROVED",
      "submittedAt": "2026-10-04T08:00:00Z",
      "managerComment": null,
      "approvedBy": "mgr-alice",
      "approvedByName": "Alice Morgan",
      "approvedAt": "2026-10-05T09:15:00Z"
    }
  ]
}
```

### Standard error response contract

All error responses return a uniform JSON body (`ApiErrorDto`):

```json
{
  "code": "INSUFFICIENT_BALANCE",
  "message": "Insufficient ANNUAL leave balance: requested 5.00 DAYS, remaining 2.00 DAYS.",
  "timestamp": "2026-12-16T12:26:10Z",
  "details": {
    "leaveType": "ANNUAL",
    "requestedDuration": 5.00,
    "remainingBalance": 2.00,
    "unit": "DAYS"
  }
}
```

| HTTP Status | `code` | Trigger |
|-------------|--------|---------|
| `400 Bad Request` | `COMMENT_TOO_LONG` | Trimmed comment exceeds 500 characters (AC-5) |
| `400 Bad Request` | `COMMENT_NOT_PLAIN_TEXT` | Comment contains HTML tags or disallowed control characters (AC-5) |
| `400 Bad Request` | `VALIDATION_ERROR` | Malformed JSON, invalid path ID type, or missing required field (e.g., blank `userId`) |
| `401 Unauthorized` | `UNAUTHORIZED` | Acting session user is missing or no longer exists in `employees` |
| `403 Forbidden` | `SELF_APPROVAL_FORBIDDEN` | Acting user attempts to approve their own leave request (AC-12) |
| `403 Forbidden` | `FORBIDDEN_NOT_DIRECT_MANAGER` | Acting user is not the requesting employee's direct manager (non-manager or other team's manager) (AC-12) |
| `403 Forbidden` | `CSRF_TOKEN_INVALID` | Missing or mismatched `X-CSRF-Token` header on a state-changing request |
| `404 Not Found` | `LEAVE_REQUEST_NOT_FOUND` | No leave request exists for `{requestId}` |
| `404 Not Found` | `USER_NOT_FOUND` | Requested `userId` in user switcher does not exist |
| `409 Conflict` | `REQUEST_NOT_PENDING` | Target leave request is already `APPROVED`, `REJECTED`, or `CANCELLED` (including concurrent approval loser) (AC-14) |
| `409 Conflict` | `CONCURRENT_MODIFICATION` | Database row lock timeout during simultaneous approval attempt |
| `422 Unprocessable Entity` | `INSUFFICIENT_BALANCE` | Remaining balance is missing, `< requested duration`, or unit mismatches (AC-7) |
| `422 Unprocessable Entity` | `INVALID_LEAVE_DATA` | Persisted request has invalid duration (`<= 0`) or negative balance corruption |
| `500 Internal Server Error` | `INTERNAL_ERROR` | Unexpected server/database error (generic message; details logged server-side only) |

### Internal Java service interface

```java
public interface ActorContextResolver {
    Employee getCurrentActor(HttpSession session); // Throws UNAUTHORIZED if missing/invalid
    Employee switchActor(HttpSession session, String userId); // Throws USER_NOT_FOUND if unknown
}
```

```java
public class LeaveApprovalService {
    public List<PendingLeaveRequestDto> getPendingRequestsForManager(Employee actor);

    @Transactional
    public ApprovalResponseDto approveLeaveRequest(Employee actor, long requestId, String rawComment);

    public EmployeeLeaveHistoryResponseDto getEmployeeLeaveHistory(Employee actor);
}
```

---

## Data models

### Embedded H2 configuration

- **Runtime mode:** File-backed H2 in `./data/leave-approval-db` (`jdbc:h2:file:./data/leave-approval-db;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;LOCK_TIMEOUT=5000`) `(assumption)` so approved requests and updated balances survive local restarts.
- **Test mode:** In-memory H2 (`jdbc:h2:mem:leave-approval-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=5000`) for fast, isolated automated tests.
- **H2 Console:** Disabled (`spring.h2.console.enabled=false`).

### Relational schema (`schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS employees (
    id            VARCHAR(64)  PRIMARY KEY,
    display_name  VARCHAR(120) NOT NULL,
    email         VARCHAR(160) NOT NULL UNIQUE,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('EMPLOYEE', 'MANAGER')),
    manager_id    VARCHAR(64)  NULL,
    CONSTRAINT fk_employees_manager
        FOREIGN KEY (manager_id) REFERENCES employees(id),
    CONSTRAINT chk_employees_no_self_manager
        CHECK (manager_id IS NULL OR manager_id <> id)
);

CREATE TABLE IF NOT EXISTS leave_balances (
    id                BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    employee_id       VARCHAR(64)   NOT NULL,
    leave_type        VARCHAR(32)   NOT NULL CHECK (leave_type IN ('ANNUAL', 'SICK', 'PERSONAL')),
    remaining_balance DECIMAL(6,2)  NOT NULL CHECK (remaining_balance >= 0),
    unit              VARCHAR(16)   NOT NULL CHECK (unit IN ('DAYS', 'HOURS')),
    updated_at        TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT fk_balances_employee
        FOREIGN KEY (employee_id) REFERENCES employees(id),
    CONSTRAINT uq_balances_employee_type
        UNIQUE (employee_id, leave_type)
);

CREATE TABLE IF NOT EXISTS leave_requests (
    id              BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    employee_id     VARCHAR(64)   NOT NULL,
    leave_type      VARCHAR(32)   NOT NULL CHECK (leave_type IN ('ANNUAL', 'SICK', 'PERSONAL')),
    start_date      DATE          NOT NULL,
    end_date        DATE          NOT NULL,
    duration        DECIMAL(6,2)  NOT NULL CHECK (duration > 0),
    duration_unit   VARCHAR(16)   NOT NULL CHECK (duration_unit IN ('DAYS', 'HOURS')),
    status          VARCHAR(20)   NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    submitted_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    manager_comment VARCHAR(500)  NULL,
    approved_by     VARCHAR(64)   NULL,
    approved_at     TIMESTAMP WITH TIME ZONE NULL,
    CONSTRAINT fk_requests_employee
        FOREIGN KEY (employee_id) REFERENCES employees(id),
    CONSTRAINT fk_requests_approved_by
        FOREIGN KEY (approved_by) REFERENCES employees(id),
    CONSTRAINT chk_requests_dates
        CHECK (end_date >= start_date),
    CONSTRAINT chk_requests_no_self_approval
        CHECK (approved_by IS NULL OR approved_by <> employee_id),
    CONSTRAINT chk_requests_approval_audit
        CHECK (
            (status <> 'APPROVED')
            OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
        )
);

CREATE INDEX IF NOT EXISTS idx_employees_manager_id
    ON employees (manager_id);

CREATE INDEX IF NOT EXISTS idx_leave_requests_status_employee
    ON leave_requests (status, employee_id, submitted_at);

CREATE INDEX IF NOT EXISTS idx_leave_requests_employee_submitted
    ON leave_requests (employee_id, submitted_at DESC);
```

### Constraint & index rationale

| Table | Constraint / Index | Purpose |
|-------|--------------------|---------|
| `employees` | `chk_employees_no_self_manager` | Prevents an employee from being configured as their own manager in the database. |
| `employees` | `idx_employees_manager_id` | Fast direct-report lookup for Manager Dashboard pending queries. |
| `leave_balances` | `uq_balances_employee_type` | Guarantees at most one balance row per `(employee_id, leave_type)` and accelerates locked balance reads/updates. |
| `leave_balances` | `CHECK (remaining_balance >= 0)` | Database-level invariant ensuring balance can never go negative even if a bug bypasses service validation. |
| `leave_requests` | `CHECK (duration > 0)` | Ensures positive numeric durations. |
| `leave_requests` | `chk_requests_no_self_approval` | Database-level enforcement reinforcing AC-12 (cannot persist `approved_by = employee_id`). |
| `leave_requests` | `chk_requests_approval_audit` | Database-level invariant guaranteeing every `APPROVED` row has both `approved_by` and `approved_at` (AC-9). |
| `leave_requests` | `VARCHAR(500)` on `manager_comment` | Matches AC-5 max length at storage level. |
| `leave_requests` | `idx_leave_requests_status_employee`, `idx_leave_requests_employee_submitted` | Optimizes Manager Dashboard pending queue and Employee Leave History reads. |

### Seeded local dataset (`SeedDataInitializer`)

Executed only when `SELECT COUNT(*) FROM employees` is `0`, ensuring idempotency across restarts:

**Employees:**

| `id` | `display_name` | `role` | `manager_id` | Test purpose |
|------|----------------|--------|--------------|--------------|
| `mgr-david` | David Patel | `MANAGER` | `NULL` | Manager of Evan & Alice (cross-team authorization test) |
| `mgr-alice` | Alice Morgan | `MANAGER` | `mgr-david` | Default active user; manager of Bob & Clara; has own pending request (self-approval test) |
| `emp-bob` | Bob Chen | `EMPLOYEE` | `mgr-alice` | Direct report with sufficient balances and pre-seeded approved history (with and without comment) |
| `emp-clara` | Clara Diaz | `EMPLOYEE` | `mgr-alice` | Direct report with insufficient `ANNUAL` balance and exact-match `SICK` balance |
| `emp-evan` | Evan Brooks | `EMPLOYEE` | `mgr-david` | Non-direct report of Alice (cross-team denial test) |

**Balances:** `emp-bob` (`ANNUAL`: 12.00 DAYS, `SICK`: 5.00 DAYS), `emp-clara` (`ANNUAL`: 2.00 DAYS, `SICK`: 4.00 DAYS), `emp-evan` (`ANNUAL`: 10.00 DAYS), `mgr-alice` (`ANNUAL`: 15.00 DAYS).

**Leave requests:**

| `id` | `employee_id` | `leave_type` | `duration` | `status` | Scenario covered |
|------|---------------|--------------|------------|----------|------------------|
| `101` | `emp-bob` | `ANNUAL` | `3.00 DAYS` | `PENDING` | Happy-path approval (12.00 -> 9.00) |
| `102` | `emp-bob` | `SICK` | `1.50 DAYS` | `PENDING` | Decimal duration deduction (5.00 -> 3.50) |
| `103` | `emp-clara` | `ANNUAL` | `5.00 DAYS` | `PENDING` | Insufficient balance block (2.00 < 5.00 -> `422`) |
| `104` | `emp-clara` | `SICK` | `4.00 DAYS` | `PENDING` | Exact-balance boundary (4.00 - 4.00 = 0.00 -> `200`) |
| `105` | `emp-evan` | `ANNUAL` | `2.00 DAYS` | `PENDING` | Cross-team denial if Alice calls API directly (`403`) |
| `106` | `mgr-alice` | `ANNUAL` | `2.00 DAYS` | `PENDING` | Self-approval block for Alice (`403`); approvable by David |
| `107` | `emp-bob` | `ANNUAL` | `2.00 DAYS` | `APPROVED` | History item with comment (`"Enjoy your vacation!"`) + non-pending conflict test (`409`) |
| `108` | `emp-bob` | `SICK` | `1.00 DAYS` | `APPROVED` | History item with `NULL` comment (displays `—` placeholder) |

### Migration & compatibility notes

- This is a greenfield standalone module inside `outputs/EPMCDMETST-68575/app/`. `schema.sql` uses idempotent `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` statements.
- Future schema evolutions (e.g., rejection reasons or accrual ledgers in follow-up stories) should introduce versioned migrations (Flyway) rather than editing `schema.sql` in place.

---

## Error handling and edge cases

### Transactional approval algorithm (`LeaveApprovalService.approveLeaveRequest`)

Validation order is chosen deliberately to fail fast on cheap/security checks and avoid unnecessary row locks when inputs or permissions are invalid, while still re-checking mutable state under lock inside the transaction:

1. **Validate comment (`CommentValidator.normalizeAndValidate`):**
   - If `rawComment == null`, normalized comment is `null`.
   - Normalize `\r\n` and `\r` to `\n`, then `trim()`.
   - If empty after trim, normalized comment is `null` (AC-4).
   - Reject ASCII control characters (`[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]`) or HTML/XML markup tags (`<\/?[a-zA-Z][^>]*>`) `(assumption)` -> throw `400 COMMENT_NOT_PLAIN_TEXT` (AC-5).
   - Check length: if `normalized.length() > 500` -> throw `400 COMMENT_TOO_LONG` (AC-5).
2. **Lock leave request row (`SELECT ... FROM leave_requests WHERE id = :id FOR UPDATE`):**
   - If absent -> throw `404 LEAVE_REQUEST_NOT_FOUND`.
3. **Load requesting employee & enforce authorization (AC-12):**
   - If `request.employeeId().equals(actor.id())` -> throw `403 SELF_APPROVAL_FORBIDDEN`.
   - Load requesting `Employee`; if `employee.managerId() == null || !employee.managerId().equals(actor.id())` -> throw `403 FORBIDDEN_NOT_DIRECT_MANAGER`.
4. **Verify request status (AC-14):**
   - If `request.status() != LeaveStatus.PENDING` -> throw `409 REQUEST_NOT_PENDING`.
5. **Validate stored request duration:**
   - If `request.duration() == null || request.duration().compareTo(BigDecimal.ZERO) <= 0` -> throw `422 INVALID_LEAVE_DATA`.
6. **Lock employee leave balance row (`SELECT ... FROM leave_balances WHERE employee_id = :employeeId AND leave_type = :leaveType FOR UPDATE`):**
   - If absent -> throw `422 INSUFFICIENT_BALANCE` (no balance record for requested leave type).
   - If `balance.unit() != request.durationUnit()` -> throw `422 INSUFFICIENT_BALANCE` (unit mismatch guard).
   - If `balance.remainingBalance().compareTo(request.duration()) < 0` -> throw `422 INSUFFICIENT_BALANCE` (AC-7).
7. **Atomic conditional updates (AC-3, AC-6, AC-9, AC-15):**
   - Capture `Instant now = clock.instant()` (UTC; injectable `java.time.Clock` for deterministic tests).
   - Execute guarded request update:
     ```sql
     UPDATE leave_requests
     SET status = 'APPROVED',
         manager_comment = :comment,
         approved_by = :approvedBy,
         approved_at = :approvedAt
     WHERE id = :id AND status = 'PENDING'
     ```
     If updated rows `!= 1` -> throw `409 REQUEST_NOT_PENDING` (triggers rollback).
   - Execute guarded balance deduction:
     ```sql
     UPDATE leave_balances
     SET remaining_balance = remaining_balance - :duration,
         updated_at = :updatedAt
     WHERE employee_id = :employeeId
       AND leave_type = :leaveType
       AND remaining_balance >= :duration
     ```
     If updated rows `!= 1` -> throw `422 INSUFFICIENT_BALANCE` (triggers rollback).
8. **Commit & return `ApprovalResponseDto`** with updated request, manager display name (`actor.displayName()`), updated remaining balance, and confirmation message.

### Edge-case matrix

| Edge Case | Handling | Expected Outcome |
|-----------|----------|------------------|
| **Concurrent approvals on same request** | Thread 1 acquires `FOR UPDATE` lock on `leave_requests(id)`; Thread 2 blocks until Thread 1 commits, then reads `status = APPROVED` (plus conditional `WHERE status = 'PENDING'` guard). | Exactly 1 returns `200 OK`; other returns `409 REQUEST_NOT_PENDING`; balance deducted once only. |
| **Concurrent approvals of two different requests for same employee & leave type** | Each locks its own `leave_requests` row, then serializes on `leave_balances(employee_id, leave_type)` `FOR UPDATE`. Strict lock order (`leave_requests` -> `leave_balances`) prevents deadlocks. | First deducts; second sees post-commit remaining balance and blocks with `422 INSUFFICIENT_BALANCE` if insufficient. |
| **Stale UI state** | Manager opens dashboard before another tab/session approves request `#101`, then clicks Approve. | Backend returns `409 REQUEST_NOT_PENDING`; UI displays conflict alert and reloads pending list so stale item disappears. |
| **Non-pending request (`APPROVED`, `REJECTED`, `CANCELLED`)** | Rejected at step 4 before modifying balance. | `409 REQUEST_NOT_PENDING`; zero mutation. |
| **Zero / exact remaining balance** | Remaining `4.00`, duration `4.00` -> `4.00 >= 4.00` passes; remaining `0.00`, duration `0.50` -> `0.00 < 0.50` blocked. | Exact match succeeds (`0.00` remaining); insufficient returns `422 INSUFFICIENT_BALANCE`. |
| **Missing balance row or invalid duration (`<= 0`)** | Handled explicitly at steps 5–6 without `NullPointerException`. | `422 INSUFFICIENT_BALANCE` or `422 INVALID_LEAVE_DATA`; zero mutation. |
| **Comment > 500 chars / CRLF boundary** | `\r\n` normalized to `\n` and trimmed before measuring length; `> 500` chars rejected before locking DB rows. | `400 COMMENT_TOO_LONG`; request stays `PENDING`; modal keeps text for user to shorten. |
| **Blank / whitespace-only comment** | Trimmed to empty string -> stored as `NULL`. | `200 OK`; `managerComment: null`; Leave History UI displays `—`. |
| **HTML-containing comment (e.g., `<script>alert(1)</script>`, `<b>ok</b>`)** | Rejected by `CommentValidator` plain-text rule `(assumption)`; additionally, UI always renders via `textContent` as defense-in-depth. | `400 COMMENT_NOT_PLAIN_TEXT`; no stored XSS possible even if angle brackets exist in DB. |
| **Plain-text comparison symbols (e.g., `"Approved (< 3 days)"`)** | Does not match HTML tag pattern `<\/?[a-zA-Z][^>]*>`. | `200 OK`; stored verbatim and rendered safely via `textContent`. |
| **Unknown `userId` in user switcher** | `EmployeeRepository.findById(userId)` returns empty. | `404 USER_NOT_FOUND`; existing session remains unchanged. |
| **Unknown or corrupted session actor** | `SessionActorContextResolver` checks DB for session `userId`. | `401 UNAUTHORIZED`; protected operations blocked. |
| **Unknown `requestId`** | `LeaveRequestRepository.findByIdForUpdate` returns empty. | `404 LEAVE_REQUEST_NOT_FOUND`. |
| **Self-approval by manager** | Checked explicitly before generic manager check (`request.employeeId == actor.id`) and reinforced by DB `CHECK` constraint. | `403 SELF_APPROVAL_FORBIDDEN`. |
| **Non-manager or cross-team manager** | `employee.managerId != actor.id`. | `403 FORBIDDEN_NOT_DIRECT_MANAGER`. |
| **Dialog cancel / Escape / double-click** | Cancel/Escape sends zero HTTP calls (AC-13); Confirm button disabled while request is in flight + backend lock protects against duplicate submits. | Zero unintended approvals or double deductions. |
| **DB lock timeout (`CannotAcquireLockException`)** | Caught by `GlobalExceptionHandler`; transaction rolls back cleanly. | `409 CONCURRENT_MODIFICATION` with retry guidance. |

---

## Security and privacy

- **Server-side authorization (AC-12):**
  - The acting user ID is stored exclusively in the server-side `HttpSession` (set via `POST /api/session/switch-user` in local standalone mode).
  - Neither `POST /api/manager/leave-requests/{id}/approve` nor `GET /api/manager/pending-requests` nor `GET /api/employee/leave-history` accepts a `managerId` or `employeeId` parameter from the client.
  - Direct-report ownership and self-approval blocking are enforced inside `LeaveApprovalService` on every request and backed by database `CHECK` constraints.
  - Session cookie is configured with `HttpOnly=true` and `SameSite=Lax` (`server.servlet.session.cookie.*`).
- **CSRF protection:**
  - `SessionCsrfFilter` generates a 256-bit `SecureRandom` Base64URL token stored in `HttpSession` and exposed via `GET /api/session`.
  - Every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api/**` must supply the matching `X-CSRF-Token` header; comparison uses constant-time `MessageDigest.isEqual`. Missing or invalid tokens fail with `403 CSRF_TOKEN_INVALID`.
- **XSS prevention:**
  - Server-side `CommentValidator` rejects HTML tags and control characters as part of the plain-text-only contract.
  - Client-side `app.js` strictly avoids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, and `document.write`; all dynamic values (names, comments, error messages, timestamps) are assigned via `textContent`.
  - `SecurityHeadersFilter` attaches `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.
- **SQL injection prevention:**
  - All database queries use `NamedParameterJdbcTemplate` with bound named parameters (`:id`, `:employeeId`, `:comment`, etc.). Dynamic SQL string concatenation is prohibited.
- **Data privacy & secrets hygiene:**
  - No credentials, API keys, or `.env` values are used or stored; H2 runs embedded in-process with the H2 web console disabled (`spring.h2.console.enabled=false`).
  - Structured application logs record `requestId`, `actorId`, `employeeId`, `outcome` (`APPROVED`, `DENIED`, `INSUFFICIENT_BALANCE`, `CONFLICT`, `VALIDATION_FAILED`), and `commentLength`—never logging raw comment text so sensitive HR/medical context is not leaked into log files.
  - Stack traces and internal SQL errors are never returned in `ApiErrorDto`.

---

## Testability and rollout

### Test strategy & AC traceability

| Test Layer | Class | Key Scenarios Verified | ACs Covered |
|------------|-------|------------------------|-------------|
| **Unit tests** | `CommentValidatorTest` | `null`/empty/whitespace -> `null`; exact 500 chars accepted; 501 chars rejected; `\r\n` normalization; HTML tags (`<script>`, `<b>`) & control chars rejected; plain text with `<` / `>` math symbols accepted. | AC-4, AC-5 |
| **Unit tests** | `LeaveApprovalServiceUnitTest` | Mocked repositories & fixed `Clock`: happy-path approval with/without comment, exact-zero balance, insufficient balance, missing balance, non-pending status, self-approval, non-direct-report manager, non-manager employee, unknown request. | AC-3, AC-4, AC-6, AC-7, AC-9, AC-12, AC-14 |
| **Concurrency & transaction integration tests** | `LeaveApprovalConcurrencyIntegrationTest` | In-memory H2 + `ExecutorService` + `CountDownLatch`: (1) two threads approving the same request simultaneously -> 1 succeeds, 1 gets `REQUEST_NOT_PENDING`, balance deducted once; (2) two threads approving two requests for same employee/type when balance only covers one -> 1 succeeds, 1 gets `INSUFFICIENT_BALANCE`; (3) simulated failure during balance deduction rolls back status change (atomicity). | AC-6, AC-7, AC-14, AC-15 |
| **Web / API integration tests (`MockMvc`)** | `LeaveApprovalApiIntegrationTest` | End-to-end HTTP tests with session & CSRF: `GET /api/manager/pending-requests` excludes other teams & self; `POST .../approve` succeeds, removes item from subsequent pending list, updates `/api/employee/leave-history` with `APPROVED`, comment (or `null`), `approvedBy`, `approvedAt`; missing/bad CSRF token returns `403`; unknown user switcher returns `404`; HTML comment returns `400`. | AC-1–AC-12, AC-14 |
| **UI manual / browser verification** | Browser (Playwright or manual local run) | Verify `Approve` button per pending row, modal open/cancel/Escape leaves state unchanged (AC-13), character counter, success confirmation banner (AC-11), immediate row removal (AC-8), Employee Leave History shows `—` for omitted comments and escaped plain text (AC-10). | AC-1, AC-2, AC-8, AC-10, AC-11, AC-13 |

### Rollout & operational considerations

- **Feature flags:** Not required `(assumption)` because this is a standalone story deliverable scoped to `outputs/EPMCDMETST-68575/app/`. If later integrated into an existing HR portal, the Manager Dashboard `Approve` button and `/api/manager/leave-requests/*/approve` endpoint can be gated behind a single boolean Spring property (`leave.approval.enabled=true`).
- **Build & local run:** `mvn test` runs all unit, API, and concurrency integration tests against in-memory H2 with zero external prerequisites. `mvn spring-boot:run` starts the app on `http://localhost:8080` with idempotent schema/seed initialization.
- **Enterprise integration seam:** `ActorContextResolver` isolates local `HttpSession` user switching from domain/service logic; adopting corporate SSO / Spring Security OAuth2 later requires only replacing `SessionActorContextResolver` and removing `SessionController`'s switch endpoint.

---

## Open questions

The following low-risk design details are resolved with explicit assumptions so implementation planning is not blocked; confirm or adjust if different behavior is preferred:

1. **HTML-tag rejection vs. store-and-escape for comments `(assumption)`:** This design both rejects HTML/XML tag patterns (e.g., `<script>...`, `<b>...`) with `400 COMMENT_NOT_PLAIN_TEXT` to enforce AC-5 ("plain text only") AND escapes all rendered output via DOM `textContent`. Confirm if HTML-like text should instead be accepted verbatim and only escaped on render.
2. **Default initial session user `(assumption)`:** Assumes `GET /api/session` initializes a fresh browser session to seeded manager `mgr-alice` ("Alice Morgan") so the Manager Dashboard is immediately populated on first load, with the top-bar switcher allowing instant switching to other managers and employees.
3. **File-backed H2 path for local runs `(assumption)`:** Assumes `./data/leave-approval-db` inside `outputs/EPMCDMETST-68575/app/` (gitignored) for persistence across local restarts, while automated tests always use ephemeral in-memory H2.
4. **Java application root directory `(assumption)`:** Assumes placing the Maven project under `outputs/EPMCDMETST-68575/app/` to keep build files cleanly separated from SDLC stage Markdown artifacts in `outputs/EPMCDMETST-68575/`.
