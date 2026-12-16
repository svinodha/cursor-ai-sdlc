# Implementation — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Requirements:** [requirement-analysis.md](./requirement-analysis.md)  
**Architecture:** [architecture.md](./architecture.md)  
**Design:** [design.md](./design.md)  
**Design review:** [design-review.md](./design-review.md)  
**Implementation plan:** [implementation-plan.md](./implementation-plan.md)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Summary

Implemented the standalone **Java 21 / Spring Boot 3.4.5 / embedded H2** web application for **Manager Dashboard — Approving Leave Request** completely inside `outputs/EPMCDMETST-68575/app/`. All 11 plan tasks were executed in order (code, schema, seed data, security filters, transactional service, REST API, static Web UI, unit tests, concurrency/atomicity tests, and `MockMvc` API integration tests), and all 47 automated tests pass against in-memory H2.

### Design-review findings incorporated

| Review Finding | Severity | Implementation Resolution |
|----------------|----------|---------------------------|
| Session initialization consistency | **major** | `SessionActorContextResolver.getCurrentActor` initializes `ACTIVE_USER_ID` to `mgr-alice` on fresh sessions (reserving `401 UNAUTHORIZED` for a stored ID missing from `employees`); `app.js` awaits `GET /api/session` on startup before issuing data fetches or mutations. |
| CWD-relative H2 file path hygiene | **major** | `application.yml` exposes `app.db.path` (`./data/leave-approval-db`), `pom.xml` anchors `spring-boot-maven-plugin` `<workingDirectory>${project.basedir}</workingDirectory>`, and `app/.gitignore` ignores `data/`, `target/`, `*.mv.db`, and `*.trace.db`. |
| `CommentValidator` HTML-tag detection | **major** | Refined to three targeted patterns (HTML constructs `<!--`/`<!`/`<?`, simple tags `</?tag>`, and attribute-bearing/unclosed tags) so malicious markup (`<script>`, `<!-- x -->`, `<img onerror=1>`, `<script src="x"`) is rejected with `400 COMMENT_NOT_PLAIN_TEXT` while plain-text comparisons (`a<b and c>d`, `Approved (< 3 days)`) are accepted. |
| `LEFT JOIN` on `leave_balances` for pending requests | **major** | `LeaveRequestRepository.findPendingForManager` uses `LEFT JOIN leave_balances` on `(employee_id, leave_type)`, returning `currentBalance: null` (rendered as `N/A` in the UI) so pending requests without a balance row remain visible (AC-1) and block on approval with `422 INSUFFICIENT_BALANCE` (AC-7). |
| H2 identity sequence sync | **minor** | `SeedDataInitializer` runs `ALTER TABLE leave_requests ALTER COLUMN id RESTART WITH 109` after seeding explicit IDs `101`–`108`. |
| Optional request body on `/approve` | **minor** | `ManagerLeaveController.approveLeaveRequest` uses `@RequestBody(required = false) ApproveLeaveRequestDto body` and treats `null` identically to `{"comment": null}`. |
| Narrow concurrency exception mapping | **minor** | `GlobalExceptionHandler` catches `PessimisticLockingFailureException` and maps it to `409 CONCURRENT_MODIFICATION`. |
| Test coverage & UI presentation | **minor** | Added `HOURS` and unit-mismatch tests in `LeaveApprovalServiceUnitTest`; `app.js` updates `csrfToken` after `switch-user`, uses `white-space: pre-wrap` for comments, renders `—` for null audit/comment fields in Leave History, and shows an empty-state notice when `hasDirectReports == false`. |
| Confirmed Design Open Questions #1 & #2 | **minor** | HTML-like comment rejection (`400 COMMENT_NOT_PLAIN_TEXT`) and default session user `mgr-alice` are implemented as confirmed. |

## Files created

All files were created strictly under `outputs/EPMCDMETST-68575/` (no pipeline framework files were modified):

### Build, configuration & database (`outputs/EPMCDMETST-68575/app/`)
- `.gitignore`
- `pom.xml`
- `src/main/resources/application.yml`
- `src/main/resources/schema.sql`
- `src/test/resources/application-test.yml`

### Backend Java source (`outputs/EPMCDMETST-68575/app/src/main/java/com/epam/leaveapproval/`)
- `LeaveApprovalApplication.java`
- `config/ActorContextResolver.java`
- `config/SessionActorContextResolver.java`
- `config/SessionCsrfFilter.java`
- `config/SecurityHeadersFilter.java`
- `config/SeedDataInitializer.java`
- `domain/EmployeeRole.java`
- `domain/LeaveType.java`
- `domain/DurationUnit.java`
- `domain/LeaveStatus.java`
- `domain/Employee.java`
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
- `web/dto/LeaveBalanceDto.java`
- `web/dto/ApprovalResponseDto.java`
- `web/dto/LeaveHistoryItemDto.java`
- `web/dto/EmployeeLeaveHistoryResponseDto.java`
- `web/dto/ApiErrorDto.java`

### Static Web UI (`outputs/EPMCDMETST-68575/app/src/main/resources/static/`)
- `index.html`
- `css/styles.css`
- `js/app.js`

### Automated tests (`outputs/EPMCDMETST-68575/app/src/test/java/com/epam/leaveapproval/`)
- `domain/CommentValidatorTest.java` (24 tests)
- `service/LeaveApprovalServiceUnitTest.java` (13 tests)
- `service/LeaveApprovalConcurrencyIntegrationTest.java` (3 tests)
- `web/LeaveApprovalApiIntegrationTest.java` (7 tests)

## Verification checkpoint results

| Checkpoint | Status | Evidence |
|------------|--------|----------|
| **CP-1: Compile & schema bootstrap** | **PASS** | `mvn -f outputs/EPMCDMETST-68575/app/pom.xml test-compile` exited `0` (Java 21 release target). |
| **CP-2: Unit tests** | **PASS** | Ran `CommentValidatorTest` (24/24) and `LeaveApprovalServiceUnitTest` (13/13) with JDK 21: **37 passed, 0 failed, 0 errors**. |
| **CP-3: Concurrency, atomicity & API integration tests** | **PASS** | Ran full `mvn -f outputs/EPMCDMETST-68575/app/pom.xml test` with JDK 21: **47 passed, 0 failed, 0 errors** (`CommentValidatorTest`: 24, `LeaveApprovalServiceUnitTest`: 13, `LeaveApprovalConcurrencyIntegrationTest`: 3, `LeaveApprovalApiIntegrationTest`: 7). Verified concurrent same-request locking, concurrent balance contention, rollback atomicity, session auto-init, `LEFT JOIN` missing-balance visibility, empty-body `/approve`, CSRF enforcement, and all error codes. |
| **CP-4: Workspace isolation & git hygiene** | **PARTIAL PASS** | Verified via `git status --short --ignored`: zero files modified outside `outputs/EPMCDMETST-68575/` and `outputs/EPMCDMETST-68575/app/target/` is properly gitignored. Live `mvn spring-boot:run` daemon startup was not left running in the background. |
| **CP-5: End-to-end browser UI verification** | **NOT RUN** | Static UI code was verified for zero unsafe DOM sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` not present) and strict CSP compatibility; interactive browser walkthrough is deferred to the verification stage or local manual run. |

## Deviations from the plan & assumptions

- **Refined `CommentValidator` multi-pattern detection:** The single-regex example in [implementation-plan.md](./implementation-plan.md) (`<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>`) would still have falsely matched `"a<b and c>d"` (via `<b and c>`). To strictly satisfy the unit test vector requirement, `CommentValidator` splits HTML detection into three targeted patterns: HTML constructs (`<!--`, `<!`, `<?`), zero-attribute tags (`</?tag>`), and attribute-bearing or unclosed tags (`<tag attr=val...`), which passes all 24 positive and negative test vectors.
- **Repository projection records `(assumption)`:** Added inner records `PendingLeaveRequestRow` and `LeaveHistoryRow` inside `LeaveRequestRepository` so the repository layer stays decoupled from `web.dto` classes.
- **JDK 21 `JAVA_HOME` requirement on hosts with JDK 26 default `(assumption)`:** On this workstation, `JAVA_HOME` defaults to JDK 26 while OpenJDK 21 (`21.0.13.1`) is installed at `C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot`. Spring Boot 3.4.5's Mockito/ByteBuddy inline mock maker requires running Maven with `JAVA_HOME` pointed to JDK 21.

## Known gaps

- Interactive browser E2E walkthrough (CP-5) and live `spring-boot:run` H2 file-creation check (second half of CP-4) have not been executed yet; they can be run in the `verification` stage using the commands below.

## How to run and test locally

All commands are run from the repository root (or from inside `outputs/EPMCDMETST-68575/app/` without the `-f` flag). Ensure `JAVA_HOME` points to JDK 21.

### Run the full test suite (in-memory H2)

```powershell
# PowerShell (if default JAVA_HOME is not JDK 21)
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
mvn -f outputs/EPMCDMETST-68575/app/pom.xml test
```

### Run the application locally (file-backed H2 inside `outputs/EPMCDMETST-68575/app/data/`)

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
mvn -f outputs/EPMCDMETST-68575/app/pom.xml spring-boot:run
```

Then open `http://localhost:8080` in a browser. To reset the local H2 database to the initial seeded state, stop the server and delete `outputs/EPMCDMETST-68575/app/data/`.

## Checklist

- [x] All code paths are under `outputs/EPMCDMETST-68575/`
- [x] Plan tasks covered or deviations noted
- [x] No secrets in code or artifacts
- [x] Local run/test steps documented (relative to the story folder)
