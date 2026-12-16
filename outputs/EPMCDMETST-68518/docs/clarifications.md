# Clarifications — EPMCDMETST-68518

> Source: answers given by the user in response to the Stage 1 (`requirement-analysis`) clarifying questions.
> Input: [requirement-analysis.md](./requirement-analysis.md)

| # | Topic | Question | Answer |
|---|-------|----------|--------|
| 1 | Tech stack & delivery format | Which stack should the code in `outputs/EPMCDMETST-68518/` target? | **React/TypeScript + Node/Express** |
| 2 | Authorization & role switching | Can a manager reject any employee's request, or only direct reports? Simulate role switching? | **Only direct reports; simulate with a user/role switcher** |
| 3 | Comment validation | Max length for the optional comment? Whitespace-only handling? | **Max 500 characters; whitespace-only is stored as no comment** |
| 4 | Leave balance model | Is balance deducted only on approval, or reserved on submission and released on rejection? | **Deducted only on approval; rejection leaves balance untouched** |
| 5 | Concurrent / invalid transitions | What happens if the request is already Approved, Rejected, or Cancelled when the manager confirms? | **Disable the Reject button when the state is stale** |
| 6 | Employee history view | Build a minimal Employee Leave History view so AC-8 can be verified end-to-end? | **Yes, build a minimal history view** |
| 7 | Audit metadata & notifications | Store `rejectedBy` / `rejectedAt`? Are notifications out of scope? | **Store `rejectedBy` and `rejectedAt`; notifications out of scope** |

## Notes

- Answer 2 narrows authorization to direct reports, which differs from the earlier draft ("any pending request"). `requirement-analysis.md` must be updated accordingly.
- Answer 5 selects disabling the Reject button for stale state. Server-side enforcement was then decided at the Stage 1 approval gate: the backend rejects non-`Pending` transitions with `409 Conflict`, and the UI refreshes the list on 409.

## Stage decisions

| Stage | Decision | Source |
|-------|----------|--------|
| 1 `requirement-analysis` | Approved, with backend `409 Conflict` guard for non-`Pending` rejects (option A) | User, Stage 1 approval gate |
| 1 `requirement-analysis` | All stage Markdown lives in `outputs/EPMCDMETST-68518/docs/` | User |
| 2 `architecture` | Approved | User, Stage 2 approval gate |
| 2 `architecture` | Existing `leave_rejection/` files in `src/` are to be replaced by the React/TypeScript + Express implementation | User, Stage 2 approval gate |
| 3 `design` | Approved | User, Stage 3 approval gate |
| 3 `design` | Comment cap applies after trimming; saved comments are trimmed; whitespace-only is stored as `null` | User, Stage 3 approval gate |
| 3 `design` | Success toast copy: `Leave request for <Employee Name> has been rejected.` | User, Stage 3 approval gate |
| 3 `design` | Manager Dashboard shows Pending direct-report requests only (no history tab) | User, Stage 3 approval gate |
| 4 `design-review` | Approved (conditional-go findings F-1 and F-2 to be addressed in the implementation plan) | User, Stage 4 approval gate |
| 5 `implementation-plan` | Approved | User, Stage 5 approval gate |
| 6 `implementation` | Approved (build passes; 39/39 tests pass; live walkthrough deferred to verification) | User, Stage 6 approval gate |
| 7 `code-review` | Approved with 5 suggestions and 1 nit to be carried into verification and PR notes (0 blockers) | User, Stage 7 approval gate |
| 8 `verification` | Approved (13/13 AC pass; 39/39 tests pass; non-blocking: oversized body returns 500 not 413, brief stale rows on persona switch, favicon 404) | User, Stage 8 approval gate |
| 9 `pr-creation` | Approved as draft; push and draft PR left to the user | User, Stage 9 approval gate |
