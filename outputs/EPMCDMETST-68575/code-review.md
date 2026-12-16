# Code Review — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Requirements:** [requirement-analysis.md](./requirement-analysis.md)  
**Design:** [design.md](./design.md)  
**Design review:** [design-review.md](./design-review.md)  
**Implementation plan:** [implementation-plan.md](./implementation-plan.md)  
**Implementation:** [implementation.md](./implementation.md)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Summary

Reviewed the complete Java 21 / Spring Boot 3.4.5 / embedded H2 implementation and automated test suite under `outputs/EPMCDMETST-68575/app/` (build configuration, schema, seed loader, security filters, domain model and validator, JDBC repositories, transactional service, REST controllers and DTOs, static Web UI, and all 4 test suites).

The implementation is clean, well-structured, and faithful to all 15 acceptance criteria (AC-1 through AC-15), all 12 confirmed decisions in [clarifications.md](./clarifications.md), and all 4 major + 5 minor conditions from [design-review.md](./design-review.md):

- **Correctness & workspace isolation:** All application code, tests, and local runtime DB config live strictly under `outputs/EPMCDMETST-68575/app/`, with `spring-boot-maven-plugin` `workingDirectory` anchored to `${project.basedir}` and `app/.gitignore` excluding `data/`, `target/`, `*.mv.db`, and `*.trace.db`.
- **Concurrency & transactional integrity:** `LeaveApprovalService.approveLeaveRequest` runs inside a single `@Transactional` boundary with strict one-way row locking (`leave_requests` `FOR UPDATE` → `leave_balances` `FOR UPDATE`), conditional SQL `WHERE` guards (`status = 'PENDING'` and `remaining_balance >= :duration`), and database-level `CHECK` constraints (`remaining_balance >= 0`, `chk_requests_no_self_approval`, `chk_requests_approval_audit`).
- **Security & privacy:** Acting user identity is resolved solely from server-side `HttpSession`; direct-report ownership and self-approval blocking are enforced server-side; `SessionCsrfFilter` validates 256-bit `SecureRandom` tokens in constant time (`MessageDigest.isEqual`) on mutating `/api/**` routes; `SecurityHeadersFilter` applies strict CSP, `nosniff`, and `X-Frame-Options: DENY`; `app.js` uses `textContent` exclusively (zero unsafe HTML sinks); all SQL uses `NamedParameterJdbcTemplate` parameterized bindings; H2 console is disabled; no secrets are present; and logs never emit raw manager comment text.

**Verdict:** **Approved** — **0 blockers**, **5 suggestions**, and **2 nits**. Ready to proceed to the `verification` stage.

## Findings

| Severity | Location | Issue | Recommendation |
|----------|----------|-------|----------------|
| **suggestion** | `app/src/main/java/com/epam/leaveapproval/domain/CommentValidator.java:45-62` | `CONTROL_CHARS_PATTERN` and `containsHtmlMarkup` regexes run *before* the `normalized.length() > MAX_LENGTH` (500) check, so arbitrarily large payloads are scanned by regexes unnecessarily (and a >500-char comment containing markup returns `COMMENT_NOT_PLAIN_TEXT` instead of `COMMENT_TOO_LONG`). Additionally, `ATTR_TAG_PATTERN` requires an `=` sign, so boolean-attribute HTML tags such as `<input disabled>` or `<script async>` pass `containsHtmlMarkup` (not an XSS risk because the UI renders via `textContent` with strict CSP, but a minor plain-text validation gap). | Check `normalized.length() > MAX_LENGTH` before running the regex checks to bound input size to 500 characters, and optionally extend markup detection (if desired) to cover known boolean-attribute tags without regressing legitimate comparisons like `a<b and c>d`. |
| **suggestion** | `app/src/main/resources/static/js/app.js:370-373` | On `200 OK` approval, `confirmApproval()` removes the approved row from `state.pendingRequests` and re-renders locally without updating `currentBalance` on any other pending rows for the same `(employeeId, leaveType)`. If an employee has multiple pending requests of the same leave type, the remaining row displays a stale balance until the manager clicks Refresh. | Either update `currentBalance` on matching `(employeeId, leaveType)` entries in `state.pendingRequests` using `result.updatedBalance.remainingBalance` before calling `renderPendingRequests()`, or await `loadManagerDashboard()` after approval. |
| **suggestion** | `app/src/main/java/com/epam/leaveapproval/repository/LeaveRequestRepository.java:31-44`, `app/src/main/resources/static/js/app.js:225-228` | `findPendingForManager` selects `lb.remaining_balance` but not `lb.unit`, so `app.js` formats `currentBalance` with `req.durationUnit`. In the edge case where a leave balance's unit differs from the request's `durationUnit`, the dashboard would label the balance with the wrong unit before the backend blocks approval with `422 INSUFFICIENT_BALANCE`. | Include `lb.unit AS balance_unit` in `PendingLeaveRequestRow` / `PendingLeaveRequestDto` and render `req.balanceUnit || req.durationUnit` in `app.js`. |
| **suggestion** | `app/src/test/java/com/epam/leaveapproval/service/LeaveApprovalConcurrencyIntegrationTest.java:76-108,141-174` | `ExecutorService` is shut down via `executor.shutdown()` outside a `try`-with-resources/`finally` block, and `future.get()` has no timeout. If a future throws or a deadlock regression occurs, the pool leaks or the test hangs indefinitely. | Use Java 21's `try (ExecutorService executor = Executors.newFixedThreadPool(2))` and `future.get(10, TimeUnit.SECONDS)` so failures clean up threads and fail fast. |
| **suggestion** | `app/src/test/java/com/epam/leaveapproval/web/LeaveApprovalApiIntegrationTest.java:231-297` | API integration tests do not yet explicitly assert `GET /api/users`, `POST /api/manager/leave-requests/0/approve` (`requestId <= 0` → `400 VALIDATION_ERROR`), malformed JSON payloads (`400 VALIDATION_ERROR`), or blank `userId` on `POST /api/session/switch-user` (`400 VALIDATION_ERROR`). | Add targeted `MockMvc` assertions for these endpoint and input-validation paths to harden regression coverage. |
| **nit** | `app/src/main/resources/static/js/app.js:58-61` | `showStatusBanner()` hides `#error-banner`, but `showErrorBanner()` does not hide `#status-banner`, allowing a prior green success banner and a new red error banner to appear simultaneously. | Call `hideStatusBanner()` at the start of `showErrorBanner()`. |
| **nit** | `app/src/main/java/com/epam/leaveapproval/config/SessionActorContextResolver.java:50` | `USER_NOT_FOUND` echoes the caller-supplied `userId` in the error message (`"User not found: " + userId.trim()`). Safe in JSON + `textContent`, but a static message is cleaner hygiene. | Use a static message such as `"Requested user was not found."`. |

## Test coverage

All 47 automated tests across 4 test classes are well-designed and cover the core domain rules, security boundaries, concurrency, and atomicity:

- **`CommentValidatorTest` (24 tests):** Thoroughly verifies null/empty/whitespace handling, CRLF/CR normalization, 500-char boundary (including CRLF), 501-char rejection, 7 legitimate plain-text math/symbol cases (`a<b and c>d`, `Approved (< 3 days)`, etc.), 9 HTML/XML markup vectors (`<script>`, `<!-- ... -->`, `<!DOCTYPE html>`, `<script src="x"`, `<img onerror=1>`, etc.), and control characters.
- **`LeaveApprovalServiceUnitTest` (13 tests):** Covers happy path with/without comment, `DAYS` and `HOURS` units, exact-zero remaining balance, insufficient balance, missing balance row, unit mismatch, self-approval, cross-team manager, non-manager employee, non-pending status, unknown request, and fail-fast comment validation prior to DB locking.
- **`LeaveApprovalConcurrencyIntegrationTest` (3 tests):** Uses real in-memory H2 + `CountDownLatch` to prove (1) concurrent approvals on the same request approve once and deduct once, (2) concurrent approvals exceeding balance allow only one and never go negative (also verifying H2 identity sequence `RESTART WITH 109`), and (3) simulated balance-deduction failure rolls back `status`, `manager_comment`, and `approved_by` atomically.
- **`LeaveApprovalApiIntegrationTest` (7 tests):** Verifies fresh-session auto-initialization to `mgr-alice`, security headers, `LEFT JOIN` visibility of missing-balance requests + `422` block, end-to-end approval → pending removal → employee leave history audit fields & `null` comment, empty-body `/approve`, CSRF rejection (`403`), authorization (`403`), and `400`/`401`/`404`/`409`/`422` error codes.
- **Remaining verification gap (deferred to `verification` stage):** Interactive browser E2E walkthrough (CP-5) and live `spring-boot:run` H2 file-creation check (second half of CP-4) were not run during implementation and should be executed in the `verification` stage.

## Required fixes

None — **0 blockers** found.

## Suggestions

1. Reorder `CommentValidator.normalizeAndValidate` to check `MAX_LENGTH` before regex matching (and optionally consider boolean-attribute HTML tags).
2. Keep `currentBalance` fresh on remaining pending rows in `app.js` after an approval succeeds (either update matching rows from `result.updatedBalance` or reload `loadManagerDashboard()`).
3. Include `balanceUnit` in `PendingLeaveRequestDto` so `app.js` renders the actual balance unit even under unit mismatch.
4. Use `try`-with-resources and `future.get(10, TimeUnit.SECONDS)` in `LeaveApprovalConcurrencyIntegrationTest`.
5. Expand `LeaveApprovalApiIntegrationTest` with assertions for `GET /api/users`, `requestId <= 0`, malformed JSON, and blank `userId` in `switch-user`.
6. *(Optional nit)* Hide `#status-banner` when `showErrorBanner()` runs, and use a static `USER_NOT_FOUND` error message.

## Recommendation

**Approve** — proceed to the `verification` stage (`verify` sub-agent) to execute full test verification, live `spring-boot:run` workspace-isolation check (CP-4), and interactive browser E2E verification (CP-5) against AC-1 through AC-15.
