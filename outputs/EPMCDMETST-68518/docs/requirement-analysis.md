# Requirement Analysis — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [clarifications.md](./clarifications.md)

## Problem statement

Managers currently need a way on the Manager Dashboard to reject pending leave requests from their direct reports and optionally provide a reason. Without a rejection workflow and optional comment, pending requests remain unresolved and employees lack visibility into why their leave was not approved.

## Goals

- Enable managers to reject pending leave requests submitted by their direct reports from the Manager Dashboard `(confirmed)`.
- Allow managers to attach an optional comment (up to 500 characters) explaining the rejection reason via a comment dialog `(confirmed)`.
- Transition the leave request status from `Pending` to `Rejected`, persist the optional comment (storing whitespace-only input as `null`) and audit metadata (`rejectedBy`, `rejectedAt`), and leave the employee's leave balance untouched `(confirmed)`.
- Immediately remove the rejected request from the manager's pending list and show a success confirmation message.
- Surface the `Rejected` status and manager's comment (when provided) in a minimal Employee Leave History view so the workflow is verifiable end-to-end `(confirmed)`.

## Non-goals

- Approving leave requests or modifying the approval workflow.
- Editing, re-opening, or appealing a rejected leave request.
- Submitting new leave requests or cancelling existing requests by employees.
- External or in-app notifications (email, SMS, Slack, or in-app alerts) `(confirmed)`.

## Constraints

- **Target tech stack:** React/TypeScript frontend + Node/Express backend `(confirmed)`.
- **Workspace isolation:** All application code and stage artifacts live inside `outputs/EPMCDMETST-68518/`.

## Scope

### In scope

- **Manager Dashboard — Pending Requests UI:** Display pending leave requests for the active manager's direct reports, with a `Reject` action button for each pending request `(confirmed)`. Disable the `Reject` button when a request's state is stale (not `Pending`) `(confirmed)`.
- **User / Role Switcher:** A simulated user/role switcher allowing switching between manager(s) and employee(s) to demonstrate authorization (direct reports only) and both dashboard/history views `(confirmed)`.
- **Rejection Comment Dialog:** Modal/dialog opened on clicking `Reject`, with an optional comment input (max 500 characters; whitespace-only normalized to `null` / no comment) `(confirmed)`, a confirm/submit action, and a cancel/dismiss action `(inferred)`.
- **Rejection Backend / State Transition:** Update request status from `Pending` to `Rejected`, enforce that the acting manager is the direct manager of the requesting employee `(confirmed)`, save optional manager comment (`null` if omitted or whitespace-only) `(confirmed)`, record `rejectedBy` and `rejectedAt` audit metadata `(confirmed)`, and leave employee leave balance untouched `(confirmed)`.
- **Pending List Update & Feedback:** Remove the rejected request from the pending list upon success and display a success confirmation message to the manager.
- **Minimal Employee Leave History View:** Display the employee's leave requests including `Rejected` status and saved manager comment (if provided) so AC-8 is verifiable end-to-end `(confirmed)`.
- **Basic Error Handling:** Handle failed rejection requests gracefully without removing the item from the pending list `(inferred)`.

### Out of scope

- Leave approval workflow (`Approve` button behavior and balance deduction on approval).
- Bulk rejection of multiple leave requests at once.
- Leave request creation, editing, or cancellation flows.
- Email, SMS, Slack, or in-app notifications `(confirmed)`.
- Payroll/HRIS external system integrations.
- Reporting/analytics on rejection rates.

## Acceptance criteria

| ID | Criterion | Source |
|----|-----------|--------|
| AC-1 | A `Reject` button is displayed for each `Pending` leave request belonging to the active manager's direct reports on the Manager Dashboard. | Story / `(confirmed)` |
| AC-2 | Clicking `Reject` opens a comment dialog where entering a comment is optional. | Story |
| AC-3 | Confirming rejection (with or without a comment) updates the leave request status from `Pending` to `Rejected`. | Story |
| AC-4 | If a manager comment is provided (up to 500 characters), it is persisted with the leave request; if omitted or whitespace-only, the rejection succeeds and the comment is stored as `null` (no comment). Comments exceeding 500 characters are prevented/rejected. | Story / `(confirmed)` |
| AC-5 | Rejecting a leave request leaves the employee's leave balance untouched (balance is deducted only on approval). | Story / `(confirmed)` |
| AC-6 | Upon successful rejection, the leave request is removed from the manager's pending requests list. | Story |
| AC-7 | A success confirmation message is displayed to the manager after the request is rejected. | Story |
| AC-8 | The employee can view the `Rejected` status and the manager's comment (if provided) in the minimal Employee Leave History view. | Story / `(confirmed)` |
| AC-9 | Cancelling or dismissing the comment dialog closes the dialog without changing the leave request status or removing it from the pending list. | `(inferred)` |
| AC-10 | When a leave request's state is stale (no longer `Pending`), the `Reject` button is disabled in the UI. | `(confirmed)` |
| AC-11 | Managers can only reject leave requests from their direct reports; non-manager users and managers of other teams cannot reject those requests. A user/role switcher is provided to simulate manager vs employee roles. | `(confirmed)` |
| AC-12 | On rejection, the system records `rejectedBy` (acting manager identifier) and `rejectedAt` (timestamp) on the leave request. | `(confirmed)` |
| AC-13 | Server-side rejection endpoint guards against invalid state transitions (non-`Pending` requests) without corrupting state or balance. *(Flagged for confirmation during architecture.)* | `(inferred)` |

## Clarified decisions

All initial clarifying questions were answered by the user in [clarifications.md](./clarifications.md):

1. **Tech stack:** React/TypeScript + Node/Express `(confirmed)`.
2. **Authorization & role switching:** Managers may reject only direct reports' requests; simulate roles via a user/role switcher `(confirmed)`.
3. **Comment validation:** Optional, max 500 characters; whitespace-only stored as no comment (`null`) `(confirmed)`.
4. **Leave balance model:** Deducted only on approval; rejection leaves balance untouched `(confirmed)`.
5. **Stale/invalid state in UI:** Disable the `Reject` button when the request state is stale (not `Pending`) `(confirmed)`.
6. **Employee Leave History view:** In scope as a minimal view so AC-8 is verifiable end-to-end `(confirmed)`.
7. **Audit metadata & notifications:** Store `rejectedBy` and `rejectedAt`; notifications (email/in-app) are out of scope `(confirmed)`.

## Clarifying questions

1. **Server-side enforcement of invalid state transitions (for architecture):** User confirmation specified disabling the `Reject` button in the UI when state is stale, but did not specify server-side behavior if a stale request still reaches the API (e.g., concurrent tab or direct API call). Should the backend reject non-`Pending` transitions with a `409 Conflict` (or similar error) and prompt the UI to refresh?

## Assumptions

- **Simulated auth/identity:** Because the user/role switcher simulates manager and employee roles in a standalone workspace, full SSO/OAuth authentication is not required `(inferred)`.
- **Data persistence:** A lightweight store (e.g., in-memory or local JSON/SQLite in Node/Express) seeded with sample managers, direct reports, and leave requests is sufficient to verify all acceptance criteria `(inferred)`.
- **Comment character counting:** The 500-character limit is enforced on the trimmed or raw input in both UI and backend validation `(inferred)`.

## Dependencies

- Seeded leave request and user data model supporting at minimum: users (`id`, `name`, `role`, `managerId`), leave requests (`id`, `employeeId`, `employeeName`, `leaveType`, `startDate`, `endDate`, `status`, `managerComment`, `rejectedBy`, `rejectedAt`), and employee leave balances.
- Manager Dashboard pending requests list, user/role switcher, and minimal Employee Leave History view.

## Risks

- **Stale state / race condition:** Disabling the `Reject` button in the UI mitigates stale clicks only when the UI knows the state is stale; without a server-side transition guard (see Clarifying questions #1), concurrent requests or direct API calls could still attempt to reject a non-`Pending` request.
- **Double-submit:** Clicking confirm multiple times before the request completes could trigger duplicate API calls if the confirm button is not disabled during submission `(inferred)`.
- **Authorization bypass:** Relying only on UI filtering for direct-report scoping without backend validation would allow unauthorized rejections via direct API calls `(inferred)`.
- **XSS / unsafe rendering:** Manager comments rendered in the Employee Leave History view must be safely escaped (React's default text rendering) to prevent script injection.

## Open questions

- **Server-side stale transition handling:** Confirm during architecture how the Node/Express API should respond when a reject request targets a non-`Pending` record (see Clarifying questions #1).
- **UI copy preferences:** Are there any specific UI/UX copy requirements for the confirmation message (e.g., `"Leave request rejected"` vs including the employee's name) or dialog labels?
- **Manager processed history:** Should rejected requests remain visible to managers in a separate "History" / "Processed" tab on the Manager Dashboard, or only in the employee's history?
