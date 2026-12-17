# Clarifications — EPMCDMETST-68575

Answers provided by the user for the `requirement-analysis` clarifying questions.

1. **Insufficient leave balance:** Block approval with an error when the remaining balance for the leave type is less than the requested duration at approval time.
2. **Leave duration:** Duration is stored as a numeric field (days or hours) on the leave request.
3. **Manager authorization scope:** A manager can approve only requests from direct reports. Self-approval is blocked.
4. **Comment constraints:** Maximum 500 characters, plain text only.
5. **Notifications and audit:** Update leave history and record `approvedBy` and `approvedAt`, displayed in the employee's leave history. No notification to the employee is in scope.
6. **Target tech stack:** Java.

## Follow-up answers (Stage 1 open items)

7. **Persistence layer:** Embedded H2 or SQLite database.
8. **Empty comment display:** Show a placeholder (for example, a dash) in leave history when no manager comment was given.

## Stage 1 approval

- Stage `requirement-analysis` approved by the user.

## Stage 2 decisions (architecture)

9. **Java web stack:** Spring Boot.
10. **Acting-user selection for local testing:** Seeded users with a simple user switcher (no real identity provider in scope).

## Stage 2 approval

- Stage `architecture` approved by the user.

## Stage 3 decisions (design)

11. **HTML-like text in comments:** Reject with `400 COMMENT_NOT_PLAIN_TEXT`.
12. **Default session user on first load:** `mgr-alice`.

## Stage 3 approval

- Stage `design` approved by the user.

## Stage 4 approval (design-review)

- Stage `design-review` approved by the user as conditional-go.
- The four major findings must be carried into the implementation plan:
  1. Session init: `getCurrentActor` initializes `mgr-alice` on a fresh session; `app.js` awaits `GET /api/session` before mutations.
  2. H2 database file path must stay inside `outputs/EPMCDMETST-68575/` (gitignore `data/`, `target/`, `*.mv.db`, `*.trace.db`).
  3. Refine the `CommentValidator` HTML-tag regex and add unit test vectors (including `a<b and c>d` and HTML comments).
  4. Pending-requests query uses `LEFT JOIN` on `leave_balances`.

## Stage 5 approval (implementation-plan)

- Stage `implementation-plan` approved by the user.
