# Improvement Backlog

> Top 15 improvements ranked by ROI for an 8-location physician referral CRM.
> Based solely on evidence from the codebase. No invented features.

## Priority Ranking

| # | Improvement | Impact | Effort | ROI |
|---|-----------|--------|--------|-----|
| 1 | Enforce location scoping | High | Medium | **Very High** |
| 2 | Split storage.ts god object | High | Medium | **Very High** |
| 3 | Add test suite | High | Medium | **Very High** |
| 4 | Fix N+1 and full-table scan queries | High | Low | **High** |
| 5 | Unify permission source of truth | Medium | Low | **High** |
| 6 | Add asyncHandler to all route handlers | Medium | Low | **High** |
| 7 | Fix staleTime: Infinity caching | Medium | Low | **High** |
| 8 | Extract raw SQL from route handlers | Medium | Medium | **Medium** |
| 9 | Add input validation to all PATCH endpoints | Medium | Medium | **Medium** |
| 10 | Add row-level ownership checks | Medium | Medium | **Medium** |
| 11 | ETL batch upserts instead of row-by-row | Medium | Low | **Medium** |
| 12 | Type-safe storage layer (eliminate `any`) | Medium | Medium | **Medium** |
| 13 | Add request-scoped logging/tracing | Low | Medium | **Low** |
| 14 | Externalize cron jobs from the web process | Low | High | **Low** |
| 15 | Add API versioning to public API | Low | Medium | **Low** |

---

## 1. Enforce Location Scoping

**Problem**: The `userLocationAccess` table exists in `shared/schema.ts` but is never joined or filtered against in any query. All users see all data across all 8 locations.

**Evidence**: `server/storage.ts` — no method references `userLocationAccess` for filtering. Every `getPhysiciansPaginated`, `getReferralsPaginated`, etc. returns all records regardless of the requesting user's location assignments.

**Fix**: Add a `getAccessibleLocationIds(userId)` helper. Inject location filtering into paginated/list queries for physicians, referrals, interactions, dashboard stats, and calendar events. Middleware or a decorator pattern could inject this automatically.

**Impact**: Critical for multi-location privacy. A Front Desk user at Location A should not see Location B's referrals.

---

## 2. Split storage.ts God Object

**Problem**: `server/storage.ts` is ~1,830 lines with 80+ methods in a single class implementing `IStorage`. Every route imports the same singleton. Cognitive load is extreme, and changes to one entity risk breaking another.

**Evidence**: Single file `server/storage.ts` handles users, physicians, interactions, referrals, tasks, calendar events, territories, collections, summaries, imports, exports, audit logs, integrations, comments, favorites, goals, templates, and search.

**Fix**: Split into domain modules:
- `storage/physicians.ts`
- `storage/referrals.ts`
- `storage/interactions.ts`
- `storage/analytics.ts`
- `storage/admin.ts`
- `storage/index.ts` (re-exports, maintains backward compatibility)

---

## 3. Add Test Suite

**Problem**: Zero test files exist in the repository. No unit tests, integration tests, or E2E tests.

**Evidence**: No `*.test.ts`, `*.spec.ts`, `__tests__/` directories, or test runner configuration (jest, vitest, playwright) found in the project.

**Fix**: Start with:
1. Integration tests for auth flow (register, login, lockout, password reset)
2. Integration tests for RBAC (verify each role's access to critical endpoints)
3. Unit tests for ETL tier scoring logic
4. Unit tests for `hasPermission()` client-side function

---

## 4. Fix N+1 and Full-Table Scan Queries

**Problem**: Several routes perform full-table scans or N+1 queries.

**Evidence**:
- `GET /api/physicians/practice-names` (`server/routes/physicians.ts`): Fetches all physicians, then groups in JavaScript to extract unique practice names. Should be `SELECT DISTINCT practice_name`.
- `GET /api/physicians/by-practice` (`server/routes/physicians.ts`): Similar full-table scan with JS filtering.
- `GET /api/provider-offices` (`server/routes/physicians.ts`): Uses raw SQL but still fetches more data than necessary for aggregation.
- ETL (`server/etl.ts`): Loads all referrals and all collections into memory, iterates per-physician per-month in nested loops.

**Fix**: Replace JavaScript aggregation with SQL `GROUP BY`, `DISTINCT`, and window functions. Use Drizzle's query builder for type-safe aggregations.

---

## 5. Unify Permission Source of Truth

**Problem**: Permissions are defined in two places that can drift independently.

**Evidence**:
- Server: `requireRole("OWNER", "DIRECTOR", "MARKETER")` per route in `server/routes/*.ts`
- Client: `hasPermission(role, action, entity)` hardcoded switch statement in `client/src/lib/auth.tsx`

**Fix**: Define a shared permission matrix in `shared/permissions.ts`. Both server middleware and client function reference the same data structure. Example: `PERMISSIONS.physician.edit = ["OWNER", "DIRECTOR", "MARKETER"]`.

---

## 6. Add asyncHandler to All Route Handlers

**Problem**: Most route handlers use bare `async (req, res) => {}` without wrapping in the existing `asyncHandler`. Unhandled promise rejections crash the process or return no response.

**Evidence**: `server/middleware/errorHandler.ts` exports `asyncHandler` but most routes in `server/routes/*.ts` don't use it — they use raw `async` callbacks and rely on try/catch within individual handlers (which many omit).

**Fix**: Wrap all async route handlers with `asyncHandler`. This ensures errors propagate to `globalErrorHandler` instead of being silently swallowed.

---

## 7. Fix staleTime: Infinity Caching

**Problem**: TanStack Query is configured with `staleTime: Infinity`, meaning cached data never becomes stale and is only refreshed on explicit invalidation.

**Evidence**: `client/src/lib/queryClient.ts` sets `staleTime: Infinity` in the default query options.

**Fix**: Set a finite `staleTime` (e.g., 30 seconds for dashboard data, 5 minutes for reference data). Keep `Infinity` only for truly static data like tiering weights. This prevents users from seeing stale data when another user makes changes.

---

## 8. Extract Raw SQL from Route Handlers

**Problem**: Route handlers contain inline raw SQL strings, mixing data access with request handling.

**Evidence**: `server/routes/physicians.ts` line 57+ (`GET /api/provider-offices`) contains a ~70-line raw SQL query with `db.execute(sql.raw(...))` directly in the route handler.

**Fix**: Move all raw SQL into `storage.ts` (or the new split storage modules). Routes should only call storage methods.

---

## 9. Add Input Validation to All PATCH Endpoints

**Problem**: Insert schemas are generated via `drizzle-zod` but PATCH/update endpoints do not consistently validate input.

**Evidence**: `insertPhysicianSchema`, `insertReferralSchema`, etc. exist for creation, but PATCH handlers often accept `req.body` directly without schema validation. Some routes do ad-hoc validation (checking specific fields), but it's inconsistent.

**Fix**: Create partial Zod schemas (`.partial()`) for each update endpoint. Validate `req.body` before passing to storage.

---

## 10. Add Row-Level Ownership Checks

**Problem**: Any user with role-level access can modify any record, regardless of who created it.

**Evidence**: `PATCH /api/tasks/:id` uses `requireAuth` only — any authenticated user can update or close any task, not just the assignee. `PATCH /api/physicians/:id/comments/:commentId` similarly allows any user to edit any comment.

**Fix**: Add ownership checks where appropriate: task updates should verify `assignedToUserId` matches the requesting user (or allow OWNER/DIRECTOR override). Comment edits should verify `userId` matches.

---

## 11. ETL Batch Upserts Instead of Row-by-Row

**Problem**: The ETL pipeline upserts physician monthly summaries one row at a time in a loop.

**Evidence**: `server/etl.ts` line 280: `for (const row of batch) { await db.insert(...).onConflictDoUpdate(...); }` — each upsert is a separate database round trip.

**Fix**: Use a single `INSERT ... ON CONFLICT DO UPDATE` with a multi-value `VALUES` clause, or use Drizzle's batch insert capabilities. For the current ~100-row batch size, this would reduce hundreds of round trips to one per batch.

---

## 12. Type-Safe Storage Layer (Eliminate `any`)

**Problem**: Several key storage methods return `any` or use `any` internally.

**Evidence**: `storage.ts` methods like `getPhysiciansPaginated`, `getDashboardStats`, `exportReferralsCsv` return untyped data. Downstream route handlers cast results without type checking.

**Fix**: Define return type interfaces for each storage method. Use Drizzle's `.$inferSelect` types for standard queries and explicit interfaces for aggregated/joined results.

---

## 13. Add Request-Scoped Logging/Tracing

**Problem**: Current logging only captures method/path/status/duration for API routes. There's no request ID or correlation for debugging multi-step operations.

**Evidence**: `server/index.ts` logging middleware captures `req.method`, `path`, `res.statusCode`, `duration`. No request ID generation or propagation.

**Fix**: Generate a UUID per request (or use `x-request-id` header). Pass it through storage calls and database queries for correlated debugging.

---

## 14. Externalize Cron Jobs from the Web Process

**Problem**: ETL, email digests, scheduled reports, and inactivity checks all run as in-process cron jobs in the same Node.js process that serves HTTP requests.

**Evidence**: `server/etl.ts` — `scheduleETL()` registers four `node-cron` jobs that run within the Express server process. If the ETL is computationally heavy, it blocks the event loop during processing.

**Fix**: For the current scale (8 locations), this is acceptable. As the system grows, consider moving cron jobs to a separate worker process or using a job queue (BullMQ, pg-boss). This also prevents duplicate job execution if running multiple server instances.

---

## 15. Add API Versioning to Public API

**Problem**: The public API (`/api/public/*`) has no version prefix. Breaking changes would affect all consumers immediately.

**Evidence**: `server/routes/publicApi.ts` registers routes under `/api/public/webhooks/patients`, `/api/public/webhooks/providers`. No `/v1/` prefix.

**Fix**: Prefix public API routes with `/api/v1/public/` and document the versioning policy. This allows non-breaking evolution of the public API.
