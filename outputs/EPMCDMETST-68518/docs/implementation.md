# Implementation — EPMCDMETST-68518

> Sources: [jira-story.md](./jira-story.md), [requirement-analysis.md](./requirement-analysis.md), [clarifications.md](./clarifications.md), [architecture.md](./architecture.md), [design.md](./design.md), [design-review.md](./design-review.md), [implementation-plan.md](./implementation-plan.md)

## Summary

Implemented the **Manager Dashboard - Rejecting Leave Request** feature (`EPMCDMETST-68518`) using the confirmed **React 18 + TypeScript (Vite)** frontend and **Node.js + Express + TypeScript** backend stack inside `outputs/EPMCDMETST-68518/src/`. All 13 acceptance criteria (`AC-1`–`AC-13`) and all design-review findings (`F-1`–`F-9`) from [design-review.md](./design-review.md) are implemented and covered by automated unit, API integration, and React component tests (**8 test files, 39/39 tests passing; server and client TypeScript + Vite production builds passing**).

## Step-by-step status against `implementation-plan.md`

| Step | Plan Task | Status | Notes |
|------|-----------|--------|-------|
| 1 | Remove legacy `leave_rejection/` prototype and scaffold workspace | **Done** | Checked `outputs/EPMCDMETST-68518/src/` — legacy `leave_rejection/` directory was already absent (`src/` was empty). Created root npm workspace `package.json`, `tsconfig.base.json`, `.gitignore` (**F-9**), and `server/` + `client/` configs. |
| 2 | Define shared domain types and API contracts (`shared/types.ts`) | **Done** | Exported domain entities, DTOs, error codes, response contracts, and `MAX_REJECTION_COMMENT_LENGTH = 500`. |
| 3 | Implement deterministic seed data and repositories (`InMemoryLeaveRepository`, `JsonFileLeaveRepository`) | **Done** | `ILeaveRepository` exposes no `LeaveBalance` mutation method (AC-5). `seedData.ts` sets `emp-1` Sick balance to `{ totalDays: 10, usedDays: 0, remainingDays: 10 }` (**F-6**). `JsonFileLeaveRepository` locks strictly at `runExclusive`, serves reads from cloned in-memory snapshot, writes to unique temp file `store.json.<pid>.<uuid>.tmp` with Windows `EPERM`/`EBUSY` rename retry, and commits memory only after rename succeeds (**F-1**). |
| 4 | Implement domain errors, comment validation, and `LeaveRequestService` | **Done** | Implemented `comment.validation.ts` (trim-first 500-char cap, whitespace-only -> `null`, **F-7**), server-side direct-report authorization, `409 Conflict` state transition guard, server-stamped `rejectedBy`/`rejectedAt`, exact toast copy `Leave request for <Employee Name> has been rejected.` (**F-7**), and deterministic sorting (`createdAt` desc, `id` asc, **F-8**). |
| 5 | Implement Express middleware, routes, app factory, entrypoint, and `reset-data` script | **Done** | Implemented `createApp({ repository, clock })`, `actorContext` (`X-User-Id`), strict `employee` role check on `/api/employee/leave-history` (**F-3**), plain-object & empty-body validation on `POST /api/leave-requests/:id/reject` (**F-5**), `16kb` JSON limit, `X-Content-Type-Options: nosniff`, structured stdout request logging, and `resetData.ts`. |
| 6 | Write and run backend unit & API integration tests | **Done** | 4 test files, **28/28 tests passing** (`comment.validation.test.ts`, `leaveRequest.service.test.ts`, `jsonFileLeave.repository.test.ts`, `api.integration.test.ts`). |
| 7 | Implement frontend API client, `App` shell, `UserRoleSwitcher`, `StatusBadge`, `ToastBanner`, and base CSS | **Done** | `leaveApi.ts` attaches `X-User-Id`, supports `AbortSignal`, and parses `ApiErrorResponse` into `ApiClientError`. Persona switching clears stale toasts and switches between `ManagerDashboard` and `EmployeeLeaveHistory`. |
| 8 | Implement `RejectLeaveDialog` and `ManagerDashboard` | **Done** | Pending-only manager table (**F-7**), disabled `Reject` on non-`Pending` rows (AC-10), accessible modal without silent `maxLength` truncation, live trimmed char counter, double-submit guard, persona-switch dialog reset + `AbortController` (**F-2**), and `404`/`409` recovery with immediate local status fallback (**F-4**). |
| 9 | Implement `EmployeeLeaveHistory` | **Done** | Renders balance summary cards (AC-5), request table with `StatusBadge`, React-escaped plain-text manager comment (`"No comment provided"` when `null`), rejection audit metadata (AC-8, AC-12), and `AbortController` on persona change. |
| 10 | Write and run frontend component tests | **Done** | 4 test files, **11/11 tests passing** (`RejectLeaveDialog.test.tsx`, `ManagerDashboard.test.tsx`, `EmployeeLeaveHistory.test.tsx`, `App.test.tsx`). |
| 11 | Execute full build, test suite, and end-to-end manual walkthrough | **Partial (deferred to verification)** | `npm install`, `npm run build`, `npm test`, and `npm run reset-data` all succeeded. Live interactive dev-server walkthrough (`npm run dev`) is deferred to the `verification` stage per pipeline instructions. |

## Files created under `outputs/EPMCDMETST-68518/src/`

### Workspace root & shared contracts
- `outputs/EPMCDMETST-68518/src/package.json`
- `outputs/EPMCDMETST-68518/src/tsconfig.base.json`
- `outputs/EPMCDMETST-68518/src/.gitignore`
- `outputs/EPMCDMETST-68518/src/shared/types.ts`

### Backend (`server/`)
- `outputs/EPMCDMETST-68518/src/server/package.json`
- `outputs/EPMCDMETST-68518/src/server/tsconfig.json`
- `outputs/EPMCDMETST-68518/src/server/vitest.config.ts`
- `outputs/EPMCDMETST-68518/src/server/src/index.ts`
- `outputs/EPMCDMETST-68518/src/server/src/app.ts`
- `outputs/EPMCDMETST-68518/src/server/src/errors.ts`
- `outputs/EPMCDMETST-68518/src/server/src/scripts/resetData.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/actorContext.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/requestLogger.ts`
- `outputs/EPMCDMETST-68518/src/server/src/middleware/errorHandler.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/health.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/users.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/managerLeave.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/leaveRequest.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/routes/employeeLeave.routes.ts`
- `outputs/EPMCDMETST-68518/src/server/src/services/comment.validation.ts`
- `outputs/EPMCDMETST-68518/src/server/src/services/leaveRequest.service.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/leave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/seedData.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/inMemoryLeave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/repositories/jsonFileLeave.repository.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/comment.validation.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/leaveRequest.service.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/jsonFileLeave.repository.test.ts`
- `outputs/EPMCDMETST-68518/src/server/src/__tests__/api.integration.test.ts`

### Frontend (`client/`)
- `outputs/EPMCDMETST-68518/src/client/package.json`
- `outputs/EPMCDMETST-68518/src/client/tsconfig.json`
- `outputs/EPMCDMETST-68518/src/client/vite.config.ts`
- `outputs/EPMCDMETST-68518/src/client/index.html`
- `outputs/EPMCDMETST-68518/src/client/src/main.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/App.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/api/leaveApi.ts`
- `outputs/EPMCDMETST-68518/src/client/src/components/UserRoleSwitcher.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/ManagerDashboard.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/RejectLeaveDialog.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/EmployeeLeaveHistory.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/StatusBadge.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/components/ToastBanner.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/styles/app.css`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/setup.ts`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/RejectLeaveDialog.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/ManagerDashboard.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/EmployeeLeaveHistory.test.tsx`
- `outputs/EPMCDMETST-68518/src/client/src/__tests__/App.test.tsx`

*(Runtime `outputs/EPMCDMETST-68518/src/server/data/store.json` is generated on demand and ignored by `outputs/EPMCDMETST-68518/src/.gitignore`.)*

## Commands run and results

All commands were executed inside `outputs/EPMCDMETST-68518/src/`:

| Command | Exit Code | Result |
|---------|-----------|--------|
| `npm install` | `0` | Installed 299 packages across `server` and `client` workspaces (Node `v24.22.1`, npm `12.2.1`). |
| `npm run build` | `0` | `@leave-rejection/server` (`tsc`) and `@leave-rejection/client` (`tsc --noEmit && vite build`, 35 modules) built cleanly with 0 errors. |
| `npm test` | `0` | **Server:** 4/4 test files passed, **28/28 tests passed** (`comment.validation.test.ts` 5, `leaveRequest.service.test.ts` 9, `jsonFileLeave.repository.test.ts` 5, `api.integration.test.ts` 9). **Client:** 4/4 test files passed, **11/11 tests passed** (`EmployeeLeaveHistory.test.tsx` 1, `App.test.tsx` 1, `RejectLeaveDialog.test.tsx` 4, `ManagerDashboard.test.tsx` 5). **Total: 8/8 files, 39/39 tests passed.** |
| `npm run reset-data` | `0` | Recreated deterministic seed store at `outputs/EPMCDMETST-68518/src/server/data/store.json`. |

## How to run and test locally

From `outputs/EPMCDMETST-68518/src/`:

```bash
npm install
npm run reset-data
npm run build
npm test
npm run dev
```

- Backend API listens on `http://localhost:3001` (`/api/health`, `/api/users`, `/api/manager/leave-requests`, `/api/leave-requests/:id/reject`, `/api/employee/leave-history`).
- Frontend SPA listens on `http://localhost:5173` and proxies `/api` to `http://localhost:3001`.

## Deviations from `implementation-plan.md`

1. **Legacy `leave_rejection/` removal (Step 1):** `outputs/EPMCDMETST-68518/src/leave_rejection/` was already absent (`outputs/EPMCDMETST-68518/src/` was an empty directory), so no file deletion was necessary.
2. **Step 11 live interactive walkthrough:** `npm install`, `npm run build`, `npm test`, and `npm run reset-data` were all executed and verified; launching long-running `npm run dev` servers for manual browser walkthrough was deferred to the `verification` stage per stage boundary rules.
3. **Express 5 `@types/express` param narrowing:** In `server/src/routes/leaveRequest.routes.ts`, narrowed `req.params.id` (`string | string[]`) before passing to `LeaveRequestService` to satisfy strict TypeScript compilation under `@types/express@5`.

## Open items for code-review

- Review `JsonFileLeaveRepository` (`server/src/repositories/jsonFileLeave.repository.ts`) locking and copy-on-write retry behavior against **F-1**, including confirming that all callers mutate only inside `runExclusive`.
- Review `ManagerDashboard` (`client/src/components/ManagerDashboard.tsx`) persona-switch abort/sequence logic (**F-2**) and `404`/`409` local status fallback (**F-4**).
- Note that `npm install` reported npm 12's `allowScripts` warning for `esbuild` postinstall scripts (precompiled platform binaries were used and both `vite build` and `vitest` succeeded cleanly) and 3 transitive dev-dependency audit notices; review whether any dependency version bumps are desired.
- Execute the Step 11 end-to-end browser walkthrough (`CP-7`) during the `verification` stage.

## Checklist

- [x] All code paths are under `outputs/EPMCDMETST-68518/src/`
- [x] Plan tasks covered (Steps 1–10 complete; Step 11 build/test/reset-data verified, live walkthrough noted as deferred to verification)
- [x] No secrets in code or artifacts
- [x] Local run/test steps documented (relative to `outputs/EPMCDMETST-68518/src/`)
