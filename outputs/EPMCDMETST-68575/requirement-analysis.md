# Requirement Analysis — EPMCDMETST-68575

**Source story:** [jira-story.md](./jira-story.md) (`EPMCDMETST-68575` — *Manager Dashboard - Approving Leave Request*)  
**Clarifications:** [clarifications.md](./clarifications.md)

## Problem statement

Managers need a way on the Manager Dashboard to approve pending employee leave requests, optionally including a comment. Today, without an approval workflow that validates authorization and leave balance, transitions request status, deducts the employee's leave balance, updates the pending queue, and surfaces the decision and audit details in the employee's leave history, employees cannot proceed with their planned leave with accurate balance tracking and visibility.

## Goals

- Enable managers to approve pending leave requests for their direct reports directly from the Manager Dashboard.
- Allow managers to attach an optional plain-text comment (up to 500 characters) via a confirmation/comment dialog before finalizing approval.
- Ensure approving a request validates sufficient leave balance and atomically updates its status from `Pending` to `Approved`, persists any provided comment along with `approvedBy` and `approvedAt`, and deducts the request's numeric duration from the employee's leave balance for that leave type.
- Remove approved requests from the manager's pending list and show a success confirmation message.
- Make the approved status, manager comment (when provided), `approvedBy`, and `approvedAt` visible in the employee's leave history.

## Non-goals

- Rejecting, cancelling, or editing leave requests (unless explicitly added in a separate story).
- Submitting new leave requests (employee request creation flow).
- Managing leave accrual policies, holiday calendars, or manual balance adjustments.
- External HRIS/payroll sync or employee notifications (email, SMS, Slack, or push).

## Scope

### In scope

- **Manager Dashboard — Pending Leave Requests list:**
  - Display an `Approve` button for each `Pending` leave request belonging to the manager's direct reports.
  - Clicking `Approve` opens a comment dialog where the manager can optionally enter a plain-text comment (max 500 characters) and confirm (or cancel) the approval.
  - Block approval and display an error message if the employee's remaining balance for the leave type is less than the requested numeric duration at approval time.
  - Remove the newly approved request from the pending list upon successful approval.
  - Display a success confirmation message to the manager after approval succeeds.
- **Approval processing & authorization:**
  - Enforce that only a manager can approve requests from their direct reports; block self-approval.
  - Transition leave request status from `Pending` to `Approved`.
  - Save the manager's optional plain-text comment (max 500 characters) with the leave request (or leave empty/null if omitted).
  - Deduct the leave request's stored numeric duration (days or hours) from the employee's leave balance for the matching leave type.
  - Record `approvedBy` and `approvedAt` audit metadata on approval.
- **Employee Leave History view:**
  - Display the `Approved` status, the manager's comment (if provided), `approvedBy`, and `approvedAt` for approved leave requests.
- **Implementation platform:**
  - Implement in Java within `outputs/EPMCDMETST-68575/`.

### Out of scope

- Rejecting or requesting changes on a leave request.
- Bulk approval of multiple leave requests at once.
- Editing or revoking an already approved leave request.
- Leave request submission form and leave balance accrual/carryover rules.
- Calculating leave duration from date ranges / holiday calendars (duration is already stored as a numeric field on the leave request).
- Email, Slack, in-app, or push notifications to the employee.

## Acceptance criteria

| ID | Criterion | Source |
|----|-----------|--------|
| AC-1 | An `Approve` button is displayed for each leave request with status `Pending` on the Manager Dashboard. | Story |
| AC-2 | Clicking `Approve` opens a comment dialog allowing the manager to optionally enter a comment and confirm or cancel the approval. | Story |
| AC-3 | Confirming approval updates the leave request status from `Pending` to `Approved`. | Story |
| AC-4 | If the manager enters a comment, it is saved with the leave request; if left blank, approval still succeeds without requiring a comment. | Story |
| AC-5 | Manager comments are plain text only and limited to a maximum of 500 characters; inputs exceeding 500 characters are rejected with a validation error. | Clarification |
| AC-6 | Upon approval, the employee's leave balance for the approved leave type is deducted by the leave request's stored numeric duration (days or hours). | Story / Clarification |
| AC-7 | If the employee's remaining balance for the leave type is less than the requested duration at approval time, approval is blocked with an error message and neither status nor balance is modified. | Clarification |
| AC-8 | Once approved, the leave request is removed from the manager's pending leave requests list. | Story |
| AC-9 | On approval, the system records `approvedBy` and `approvedAt` on the leave request. | Clarification |
| AC-10 | The employee can view the `Approved` status, the manager's comment (if provided), `approvedBy`, and `approvedAt` in their leave history. | Story / Clarification |
| AC-11 | A success confirmation message is displayed to the manager after the approval completes. | Story |
| AC-12 | A manager can approve only pending requests from their direct reports; attempts by non-managers, managers of other teams, or self-approval by a manager on their own request are blocked. | Clarification |
| AC-13 | Cancelling or dismissing the comment dialog leaves the leave request in `Pending` status with no balance deduction or comment saved. | `(inferred)` |
| AC-14 | Attempting to approve a request that is no longer `Pending` (e.g., already approved or cancelled) is rejected with an error message and does not double-deduct the leave balance. | `(inferred)` |
| AC-15 | Status update, comment/audit persistence, and leave balance deduction occur atomically so partial updates cannot occur on failure. | `(inferred)` |

## Resolved clarifications

1. **Insufficient leave balance:** *What should happen if the employee's remaining balance for the requested leave type is less than the requested duration at approval time?*  
   **Answer:** Block approval with an error when the remaining balance for the leave type is less than the requested duration at approval time.
2. **Leave duration calculation:** *Is the leave duration already stored as a numeric value on the leave request, or calculated from start/end dates?*  
   **Answer:** Duration is stored as a numeric field (days or hours) on the leave request.
3. **Manager authorization scope:** *Can a manager approve only direct reports, and should self-approval be blocked?*  
   **Answer:** A manager can approve only requests from direct reports. Self-approval is blocked.
4. **Comment constraints:** *Is there a maximum character length or plain-text-only requirement for the optional manager comment?*  
   **Answer:** Maximum 500 characters, plain text only.
5. **Notifications & audit fields:** *Should approval trigger any notification to the employee, and should `approvedBy` and `approvedAt` be stored and displayed in leave history?*  
   **Answer:** Update leave history and record `approvedBy` and `approvedAt`, displayed in the employee's leave history. No notification to the employee is in scope.
6. **Target tech stack & persistence:** *What tech stack and storage layer should be used?*  
   **Answer:** Java. The persistence layer was not specified and remains an open question.

## Assumptions

- **Comment whitespace:** Leading/trailing whitespace on optional comments is trimmed before validation and storage; a whitespace-only comment is treated as omitted `(inferred)`.
- **Duration unit consistency:** The numeric duration on a leave request and the employee's leave balance for that leave type share the same unit (days or hours) `(inferred)`.
- **Reporting hierarchy:** Each employee record has an identifiable manager relationship (`managerId` or equivalent) to enforce direct-report authorization `(inferred)`.

## Dependencies

- **Existing data models / views:** Pending leave requests data (with numeric duration and leave type), employee leave balances by leave type, manager–direct-report relationships, Manager Dashboard UI, and Employee Leave History UI (or seeded equivalents within `outputs/EPMCDMETST-68575/`).
- **Authentication / role context:** Mechanism to identify the acting manager and the viewing employee (or role switcher/mock auth if built as a standalone Java application).

## Risks

- **Double deduction / race condition:** If two approval requests are submitted concurrently for the same pending request, the employee's leave balance could be deducted twice unless the `Pending -> Approved` transition and balance deduction are guarded atomically.
- **Inconsistent balance state:** If the request status updates to `Approved` but balance deduction fails, the system would be left in an inconsistent state.
- **Unspecified persistence layer:** Proceeding to architecture/design without a confirmed persistence layer for the Java implementation (e.g., in-memory, H2/SQLite, file-based, or external DB) may require adjustments if the chosen storage does not match expectations.

## Open questions

- **Persistence layer:** Which storage/persistence layer should be used for the Java implementation (e.g., in-memory seeded store, embedded H2/SQLite database, JSON file, or another database)?
- **UI/UX details:** Are there specific UI/UX or accessibility requirements for the comment dialog and success confirmation message (e.g., toast vs. inline banner, keyboard dismissal)?
- **Empty comment display:** Should the employee's leave history omit the comment field when no comment was provided, or show a placeholder like `—`?
