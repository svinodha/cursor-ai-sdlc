# Implementation Plan — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Requirements:** [requirement-analysis.md](./requirement-analysis.md)  
**Architecture:** [architecture.md](./architecture.md)  
**Design:** [design.md](./design.md)  
**Design review:** [design-review.md](./design-review.md) (`conditional-go`, approved)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Summary

This plan breaks the reviewed Java 21 / Spring Boot 3.4.x / embedded H2 technical design into 11 ordered implementation and verification tasks. All application code, configuration, tests, and local runtime database files live strictly under `outputs/EPMCDMETST-68575/app/` with zero modifications to the SDLC pipeline framework (`src/sdlc_pipeline/`, `agents/`, `.cursor/`).

### Design-review conditional-go conditions incorporated

All 4 **major** findings (required by [clarifications.md](./clarifications.md) Stage 4 approval) and all 5 **minor** findings from [design-review.md](./design-review.md) are integrated directly into the tasks below:

| Review Finding | Severity | Resolution in This Plan | Target Tasks |
|----------------|----------|-------------------------|--------------|
| Session init contract (`getCurrentActor` vs `GET /api/session`) | **major** | `SessionActorContextResolver.getCurrentActor` initializes `ACTIVE_USER_ID` to `mgr-alice` on a fresh session (reserving `401` for a stored ID missing from `employees`); `app.js` awaits `GET /api/session` on startup before issuing data fetches or mutations. | Tasks 5, 8, 10 |
| CWD-relative H2 file path hygiene | **major** | Configure `app.db.path` in `application.yml`, set `spring-boot-maven-plugin` `<workingDirectory>${project.basedir}</workingDirectory>` so `./data/leave-approval-db` stays inside `outputs/EPMCDMETST-68575/app/data/` even when invoked from the repo root, and add `outputs/EPMCDMETST-68575/app/.gitignore` for `data/`, `target/`, `*.mv.db`, `*.trace.db`. | Tasks 1, 11 |
| `CommentValidator` HTML-tag regex false positives/negatives | **major** | Refine regex to match realistic HTML/XML tags (`<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>`), HTML comments/declarations/PIs (`<!--`, `<!`, `<?`), and unclosed tag starts (`<[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>]*)$`), while permitting plain-text comparisons (`a<b and c>d`, `Approved (< 3 days)`), backed by explicit unit test vectors. | Tasks 3, 9 |
| Missing `LEFT JOIN` on `leave_balances` for pending requests | **major** | Use `LEFT JOIN leave_balances` on `(employee_id, leave_type)` in `LeaveRequestRepository.findPendingForManager`, returning `currentBalance: null` (displayed as `N/A` or `0.00` in UI) so requests without a balance row remain visible (AC-1) and block on approval with `422 INSUFFICIENT_BALANCE` (AC-7). | Tasks 4, 8, 10 |
| H2 identity sequence sync after explicit seeded IDs (`101`–`108`) | **minor** | Execute `ALTER TABLE leave_requests ALTER COLUMN id RESTART WITH 109` at the end of `SeedDataInitializer`. | Task 2 |
| Optional request body on `/approve` | **minor** | Annotate `ManagerLeaveController.approve` with `@RequestBody(required = false) ApproveLeaveRequestDto body` and treat `null` as `{"comment": null}`. | Tasks 7, 10 |
| Narrow lock exception mapping | **minor** | Catch `PessimisticLockingFailureException` in `GlobalExceptionHandler` and map to `409 CONCURRENT_MODIFICATION`. | Tasks 7, 10 |
| Test coverage & UI presentation details | **minor** | Add `HOURS` and unit-mismatch unit tests; update `app.js` `csrfToken` after `switch-user`; apply `white-space: pre-wrap` to comment cells; render `—` for null audit/comment fields in Leave History; show empty-state notice when `hasDirectReports == false`. | Tasks 8, 9 |
| Design Open Questions #1 & #2 already confirmed | **minor** | Treat HTML-tag rejection (`400 COMMENT_NOT_PLAIN_TEXT`) and default user `mgr-alice` as finalized decisions per [clarifications.md](./clarifications.md) (#11, #12). | Tasks 3, 5 |

### Explicit assumptions carried forward

- **Maven & JDK availability `(assumption)`:** Local environment has JDK 21 and Maven 3.9+ installed (or compatible Maven wrapper if added during implementation).
- **Working directory anchoring `(assumption)`:** Configuring `<workingDirectory>${project.basedir}</workingDirectory>` in `spring-boot-maven-plugin` plus an overridable `app.db.path` property (`./data/leave-approval-db`) keeps H2 files inside `outputs/EPMCDMETST-68575/app/data/` whether run from `outputs/EPMCDMETST-68575/app/` or via `mvn -f outputs/EPMCDMETST-68575/app/pom.xml spring-boot:run` from the repository root.
- **Missing balance display in Manager Dashboard `(assumption)`:** When `currentBalance` is `null` (via `LEFT JOIN`), the Manager Dashboard renders `N/A` in the Current Balance column while keeping the `Approve` button active so the server-side `422 INSUFFICIENT_BALANCE` rule is enforced consistently.

## Tasks

| # | Task | Outcome | Depends on |
|---|------|---------|------------|
| 1 | **Scaffold Maven project, H2 config, and local `.gitignore`** | `outputs/EPMCDMETST-68575/app/pom.xml` (Java 21, Spring Boot 3.4.x, `spring-boot-starter-web`, `spring-boot-starter-jdbc`, H2, `spring-boot-starter-test`, `spring-boot-maven-plugin` with `workingDirectory=${project.basedir}`), `app/.gitignore` (`data/`, `target/`, `*.mv.db`, `*.trace.db`), `application.yml` (configurable `app.db.path`, H2 console disabled, `HttpOnly`/`SameSite=Lax` cookie), `application-test.yml` (in-memory H2), and `LeaveApprovalApplication.java` (with injectable `Clock` bean) compile cleanly. | None |
| 2 | **Create relational schema and idempotent seed data loader** | `schema.sql` defines `employees`, `leave_balances`, and `leave_requests` with all `CHECK`, `FOREIGN KEY`, `UNIQUE` constraints and indexes; `SeedDataInitializer.java` seeds the 5 employees (`mgr-david`, `mgr-alice`, `emp-bob`, `emp-clara`, `emp-evan`), balances, and requests `101`–`108` only when `employees` is empty, and runs `ALTER TABLE leave_requests ALTER COLUMN id RESTART WITH 109`. | Task 1 |
| 3 | **Implement domain records, error hierarchy, and refined `CommentValidator`** | Domain enums/records (`Employee`, `EmployeeRole`, `LeaveType`, `DurationUnit`, `LeaveStatus`, `LeaveBalance`, `LeaveRequest`), `ErrorCode`, `LeaveApprovalException`, and `CommentValidator` (CRLF normalization, trim, blank→`null`, `<= 500` chars, control-char rejection, refined HTML/XML tag + comment/declaration/unclosed-tag rejection while permitting `a<b and c>d` and `Approved (< 3 days)`). | Task 1 |
| 4 | **Implement JDBC repositories with row locking and `LEFT JOIN`** | `EmployeeRepository`, `LeaveBalanceRepository` (`findByEmployeeId`, `findForUpdate`, guarded `deductBalance`), and `LeaveRequestRepository` (`findPendingForManager` with `LEFT JOIN leave_balances`, `findHistoryForEmployee`, `findByIdForUpdate`, guarded `approveIfPending`) implemented exclusively with `NamedParameterJdbcTemplate` parameterized SQL. | Tasks 2, 3 |
| 5 | **Implement session actor resolution, CSRF filter, and security headers filter** | `ActorContextResolver` and `SessionActorContextResolver` (auto-initializes `ACTIVE_USER_ID` to `mgr-alice` on fresh sessions; throws `401 UNAUTHORIZED` only if a stored ID is missing from `employees`), `SessionService`, `SessionCsrfFilter` (256-bit `SecureRandom` token, constant-time `MessageDigest.isEqual` on mutating `/api/**`), and `SecurityHeadersFilter` (CSP, `nosniff`, `DENY`). | Tasks 3, 4 |
| 6 | **Implement transactional `LeaveApprovalService`** | `getPendingRequestsForManager`, `getEmployeeLeaveHistory`, and `@Transactional approveLeaveRequest` executing the strict 8-step order: validate comment → lock `leave_requests` → check self-approval & direct-report manager → check `PENDING` status → check positive duration → lock `leave_balances` & validate existence/unit/balance → guarded `UPDATE leave_requests` & `UPDATE leave_balances` → structured logging (requestId, actorId, employeeId, outcome, commentLength — never raw comment text). | Tasks 3, 4 |
| 7 | **Implement REST controllers, DTOs, and `GlobalExceptionHandler`** | All API DTOs, `SessionController` (`/api/users`, `/api/session`, `/api/session/switch-user`), `ManagerLeaveController` (`/api/manager/pending-requests`, `/api/manager/leave-requests/{requestId}/approve` with `@RequestBody(required = false)`), `EmployeeLeaveController` (`/api/employee/leave-history`), and `GlobalExceptionHandler` mapping `LeaveApprovalException`, `PessimisticLockingFailureException` (`409 CONCURRENT_MODIFICATION`), malformed input (`400 VALIDATION_ERROR`), and fallback (`500 INTERNAL_ERROR`) to `ApiErrorDto`. | Tasks 5, 6 |
| 8 | **Build static Web UI (Manager Dashboard, Comment Modal, Leave History)** | `index.html`, `css/styles.css` (`white-space: pre-wrap` for comments), and `js/app.js` implementing: startup `await GET /api/session` before data loads/mutations, user switcher updating `csrfToken`, Manager Dashboard table with `Approve` button (AC-1) and `N/A` for null balances, empty-state notice when `hasDirectReports == false` or queue empty, accessible comment modal (`<dialog>`, 500-char counter, Cancel/Escape no-op, in-flight button disable) (AC-2, AC-13), immediate row removal + `role="status"` confirmation banner on `200` (AC-8, AC-11), inline/dashboard alerts + list refresh on `409` (AC-7, AC-14), and Employee Leave History using `textContent` exclusively with `—` for null comment/audit fields (AC-10). | Task 7 |
| 9 | **Write unit tests (`CommentValidatorTest`, `LeaveApprovalServiceUnitTest`)** | Unit tests covering all `CommentValidator` edge cases (including `a<b and c>d`, `Approved (< 3 days)`, `<!-- x -->`, `<!DOCTYPE html>`, `<script src="x"`, `<img onerror=1>`, `<b>ok</b>`, 500 vs 501 chars, CRLF, blank→`null`, control chars) and `LeaveApprovalService` rules (happy path with/without comment, `DAYS` & `HOURS`, unit mismatch, exact-zero balance, insufficient/missing balance, non-pending, self-approval, non-direct-report, non-manager, unknown request). | Tasks 3, 6 |
| 10 | **Write concurrency, atomicity, and `MockMvc` API integration tests** | `LeaveApprovalConcurrencyIntegrationTest` verifies concurrent same-request approval (1 succeeds, 1 gets `409 REQUEST_NOT_PENDING`, single deduction), concurrent same-employee/type approvals exceeding balance (1 succeeds, 1 gets `422 INSUFFICIENT_BALANCE`), and rollback atomicity on deduction failure (AC-14, AC-15). `LeaveApprovalApiIntegrationTest` verifies session auto-init to `mgr-alice`, CSRF enforcement, empty-body `/approve`, `LEFT JOIN` visibility when balance row is absent, user switching, direct-report filtering, leave history audit fields, and all error codes (`400`/`401`/`403`/`404`/`409`/`422`). | Tasks 7, 8 |
| 11 | **Execute full build, workspace hygiene, and browser verification** | `mvn test` passes cleanly from both `outputs/EPMCDMETST-68575/app/` and repo root (`mvn -f ...`); local `spring-boot:run` starts with zero errors, writes H2 files exclusively under `outputs/EPMCDMETST-68575/app/data/`, and all UI acceptance criteria (AC-1 through AC-15) are verified end-to-end in a browser. | Tasks 8, 9, 10 |

## Touchpoints

All files to be created live strictly under `outputs/EPMCDMETST-68575/app/`:

### Build, configuration & workspace hygiene
- `outputs/EPMCDMETST-68575/app/.gitignore`
- `outputs/EPMCDMETST-68575/app/pom.xml`
- `outputs/EPMCDMETST-68575/app/src/main/resources/application.yml`
- `outputs/EPMCDMETST-68575/app/src/main/resources/schema.sql`
- `outputs/EPMCDMETST-68575/app/src/test/resources/application-test.yml`

### Backend Java application (`outputs/EPMCDMETST-68575/app/src/main/java/com/epam/leaveapproval/`)
- `LeaveApprovalApplication.java`
- `config/ActorContextResolver.java`
- `config/SessionActorContextResolver.java`
- `config/SessionCsrfFilter.java`
- `config/SecurityHeadersFilter.java`
- `config/SeedDataInitializer.java`
- `domain/Employee.java`
- `domain/EmployeeRole.java`
- `domain/LeaveType.java`
- `domain/DurationUnit.java`
- `domain/LeaveStatus.java`
- `domain/LeaveBalance.java`
- `domain/LeaveRequest.java`
- `domain/CommentValidator.java`
- `exception/ErrorCode.java`
- `exception/LeaveApprovalException.java`
- `exception/GlobalExceptionHandler.java`
- `repository/EmployeeRepository.java`
- `repository/LeaveBalanceRepository.java`
- `repository/LeaveRequestRepository.java`
- `service/SessionService.java`
- `service/LeaveApprovalService.java`
- `web/SessionController.java`
- `web/ManagerLeaveController.java`
- `web/EmployeeLeaveController.java`
- `web/dto/UserSummaryDto.java`
- `web/dto/SessionResponseDto.java`
- `web/dto/SwitchUserRequestDto.java`
- `web/dto/PendingLeaveRequestDto.java`
- `web/dto/ApproveLeaveRequestDto.java`
- `web/dto/ApprovalResponseDto.java`
- `web/dto/LeaveBalanceDto.java`
- `web/dto/EmployeeLeaveHistoryResponseDto.java`
- `web/dto/LeaveHistoryItemDto.java`
- `web/dto/ApiErrorDto.java`

### Static Web UI (`outputs/EPMCDMETST-68575/app/src/main/resources/static/`)
- `index.html`
- `css/styles.css`
- `js/app.js`

### Automated tests (`outputs/EPMCDMETST-68575/app/src/test/java/com/epam/leaveapproval/`)
- `domain/CommentValidatorTest.java`
- `service/LeaveApprovalServiceUnitTest.java`
- `service/LeaveApprovalConcurrencyIntegrationTest.java`
- `web/LeaveApprovalApiIntegrationTest.java`

## Verification checkpoints

| Checkpoint | Trigger | Command / Action | Expected Result | ACs / Findings Verified |
|------------|---------|------------------|-----------------|-------------------------|
| **CP-1: Compile & schema bootstrap** | After Task 2 | `mvn -f outputs/EPMCDMETST-68575/app/pom.xml test-compile` | Compiles cleanly with Java 21; no missing dependencies. | Task 1–2 baseline |
| **CP-2: Unit tests** | After Task 9 | `mvn -f outputs/EPMCDMETST-68575/app/pom.xml test -Dtest=CommentValidatorTest,LeaveApprovalServiceUnitTest` | All unit tests pass, including `a<b and c>d`, `<!-- x -->`, `<script src="x"`, `HOURS` duration, unit mismatch, exact-zero balance, and authorization checks. | AC-3–AC-7, AC-9, AC-12, AC-14; Major #3, Minor #4 |
| **CP-3: Concurrency, atomicity & API integration tests** | After Task 10 | `mvn -f outputs/EPMCDMETST-68575/app/pom.xml test` | Full test suite passes against in-memory H2: concurrent double-approval prevented, rollback atomicity proven, session auto-init to `mgr-alice` verified, `LEFT JOIN` missing-balance request visible and blocked with `422`, empty-body POST `/approve` succeeds, CSRF rejects missing/bad token with `403`. | AC-1–AC-12, AC-14, AC-15; Major #1, Major #4, Minor #1–#3 |
| **CP-4: Workspace isolation & local run** | After Task 11 | Start app from repo root: `mvn -f outputs/EPMCDMETST-68575/app/pom.xml spring-boot:run`; verify `git status` shows no `data/`, `*.mv.db`, or `target/` files at repo root or tracked in git. | Server listens on `http://localhost:8080`; H2 files are created only inside gitignored `outputs/EPMCDMETST-68575/app/data/`. | Major #2 |
| **CP-5: End-to-end UI verification** | After Task 11 | Open `http://localhost:8080` (browser or Playwright): (1) Confirm default user `Alice Morgan` sees Bob & Clara's pending requests with `Approve` buttons (not Evan's or Alice's own); (2) Click `Approve` → Cancel / `Escape` → verify no change; (3) Approve `#101` with comment → verify modal closes, row disappears, success banner displays; (4) Attempt `#103` (insufficient balance) → verify error alert and unchanged status/balance; (5) Attempt HTML comment `<script>alert(1)</script>` → verify `400` inline modal error; (6) Switch user to `Bob Chen` → open `My Leave History` → verify `#101` shows `Approved`, comment, `Alice Morgan`, timestamp, updated `ANNUAL` balance (`9.00`), and `#108` shows `—` for omitted comment; (7) Switch to `Bob Chen` on Manager Dashboard → verify empty-state notice. | All interactive flows match acceptance criteria with zero console errors and zero `innerHTML` usage. | AC-1, AC-2, AC-4, AC-5, AC-7, AC-8, AC-10, AC-11, AC-12, AC-13; Major #1, Minor #4 |

## Risks / rollback

### Risks & mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| **H2 `MODE=PostgreSQL` syntax subtleties** (`SELECT ... FOR UPDATE`, `ALTER TABLE ... RESTART WITH`, `TIMESTAMP WITH TIME ZONE`) | Repository or seed queries could fail at startup or under concurrency tests. | Verify schema bootstrap, sequence restart, and `FOR UPDATE` locking directly in `LeaveApprovalConcurrencyIntegrationTest` and `LeaveApprovalApiIntegrationTest` (CP-3). |
| **Regex edge cases in `CommentValidator`** | Overly strict pattern blocks valid plain text; overly loose pattern permits HTML markup. | Lock down explicit positive and negative test vectors in `CommentValidatorTest` (CP-2) and keep DOM `textContent`-only rendering + CSP as defense-in-depth. |
| **CWD-dependent file writes when running Maven from repo root** | H2 database files could be written outside `outputs/EPMCDMETST-68575/`. | Anchor `spring-boot-maven-plugin` `workingDirectory` to `${project.basedir}`, expose `app.db.path`, add `app/.gitignore`, and verify via `git status` in CP-4. |
| **Local toolchain mismatch (JDK or Maven version)** | Build fails if JDK < 21 or Maven is unavailable. | Verify `java -version` and `mvn -version` at the start of Task 1; no external services or Node.js toolchain are required. |

### Rollback

- Because all application files are isolated inside `outputs/EPMCDMETST-68575/app/` and no existing repository files are modified, rolling back the entire implementation requires only deleting `outputs/EPMCDMETST-68575/app/` (or reverting the story branch/commit).
- Local runtime database state can be reset cleanly at any time by stopping the server and deleting `outputs/EPMCDMETST-68575/app/data/`, allowing `schema.sql` and `SeedDataInitializer` to recreate the clean seeded dataset on next startup.
