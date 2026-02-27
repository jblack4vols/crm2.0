# Permissions & Access Control

## Roles

| Role | Intended Use |
|------|-------------|
| OWNER | Full system access. Bypasses all role checks. Manages users, settings, API keys. |
| DIRECTOR | Operational lead. Manages most entities, runs imports/exports, views analytics. |
| MARKETER | Field rep. Creates/edits physicians, interactions, calendar events. |
| FRONT_DESK | Limited. Can only create/edit referrals. |
| ANALYST | Read-only analytics. Views dashboards, tiering, exports. |

## Server-Side Enforcement

Access control is enforced by two middleware functions in `server/routes/shared.ts`:

### requireAuth
Checks that `req.session.userId` exists. Any authenticated user passes.

### requireRole(...roles)
1. Checks `req.session.userId` exists
2. Fetches user from database
3. If user's role is `OWNER` → always passes (implicit bypass)
4. If user's role is in the provided `roles` array → passes
5. Otherwise → 403 Forbidden

## Route-Level Access Matrix

> OWNER always has access (implicit bypass). The table shows which additional roles are granted access.

### Physicians
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/physicians/* (list, search, detail) | Any authenticated user |
| GET /api/physicians/tiering, /declining | DIRECTOR, MARKETER, ANALYST |
| POST /api/physicians | DIRECTOR, MARKETER |
| PATCH /api/physicians/:id | DIRECTOR, MARKETER |
| DELETE /api/physicians/:id | DIRECTOR |
| POST /api/physicians/:id/restore | DIRECTOR |
| POST /api/physicians/bulk-assign, bulk-status, bulk-delete | DIRECTOR |
| POST /api/physicians/merge | DIRECTOR |
| GET /api/physicians/duplicates | DIRECTOR |
| GET /api/physicians/:id/comments | Any authenticated user |
| POST /api/physicians/:id/comments | Any authenticated user |
| PATCH /api/physicians/:id/comments/:commentId | Any authenticated user |
| DELETE /api/physicians/:id/comments/:commentId | DIRECTOR |

### Interactions
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/interactions | Any authenticated user |
| POST /api/interactions | DIRECTOR, MARKETER |
| PATCH /api/interactions/:id | DIRECTOR, MARKETER |
| DELETE /api/interactions/:id | DIRECTOR, MARKETER |
| POST /api/interactions/:id/restore | DIRECTOR, MARKETER |

### Referrals
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/referrals, /referrals/paginated | Any authenticated user |
| POST /api/referrals | DIRECTOR, MARKETER, FRONT_DESK |
| PATCH /api/referrals/:id | DIRECTOR, MARKETER, FRONT_DESK |
| DELETE /api/referrals/:id | DIRECTOR |
| POST /api/referrals/:id/restore | DIRECTOR |
| DELETE /api/referrals/all, /bulk | OWNER only |
| POST /api/referrals/restore-all | OWNER only |
| GET /api/referrals/duplicates | DIRECTOR |
| GET /api/referrals/unlinked | DIRECTOR |
| POST /api/referrals/:id/link, /self-referral | DIRECTOR |
| GET /api/referrals/:id/suggested-matches | DIRECTOR |

### Tasks
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/tasks | Any authenticated user |
| POST /api/tasks | DIRECTOR, MARKETER |
| PATCH /api/tasks/:id | Any authenticated user |

### Calendar Events
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/calendar-events | Any authenticated user |
| POST /api/calendar-events | DIRECTOR, MARKETER |
| PATCH /api/calendar-events/:id | DIRECTOR, MARKETER |
| DELETE /api/calendar-events/:id | DIRECTOR, MARKETER |

### Territories & Collections
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/territories | Any authenticated user |
| POST /api/territories | DIRECTOR |
| PATCH /api/territories/:id | DIRECTOR |
| DELETE /api/territories/:id | DIRECTOR |
| GET /api/collections | Any authenticated user |
| POST /api/collections | DIRECTOR |

### Dashboard & Analytics
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/dashboard/stats, /funnel, /hit-list | Any authenticated user |
| GET /api/dashboard/territory/:id, /location/:id | Any authenticated user |
| GET /api/physicians/:id/monthly | Any authenticated user |
| GET /api/dashboard/executive | DIRECTOR, ANALYST |
| GET /api/dashboard/correlation, /geographic | DIRECTOR, ANALYST |
| GET /api/tiering-weights | DIRECTOR, ANALYST |
| PATCH /api/tiering-weights | OWNER only |
| POST /api/etl/run | DIRECTOR |
| GET /api/activity-feed | DIRECTOR, MARKETER, ANALYST |
| GET /api/reports/user-activity | DIRECTOR |
| GET /api/leaderboard | DIRECTOR, ANALYST |

### Admin
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/audit-logs | DIRECTOR |
| GET/PATCH /api/settings/audit-retention | OWNER only |
| POST /api/audit-logs/purge | OWNER only |
| GET/PATCH /api/settings/etl-schedule | OWNER only |
| GET/POST/PATCH/DELETE /api/scheduled-reports | DIRECTOR |
| POST /api/scheduled-reports/:id/run | DIRECTOR |

### Exports
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/export/physicians | DIRECTOR, ANALYST |
| GET /api/export/referrals | DIRECTOR, ANALYST |
| GET /api/export/interactions | DIRECTOR, ANALYST |
| GET /api/export/tasks | DIRECTOR |
| GET /api/export/audit-logs | OWNER only |

### Users
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/users | Any authenticated user |
| POST /api/users | OWNER only |
| PATCH /api/users/:id | OWNER only |
| DELETE /api/users/:id | OWNER only |
| GET /api/marketers | Any authenticated user |
| GET /api/marketer-territories | DIRECTOR, MARKETER |
| GET /api/admin/pending-users | OWNER only |
| POST /api/admin/approve-user/:id | OWNER only |
| POST /api/admin/reject-user/:id | OWNER only |

### Locations
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/locations | Any authenticated user |
| POST /api/locations | DIRECTOR |
| PATCH /api/locations/:id | DIRECTOR |
| DELETE /api/locations/:id | OWNER only |

### Integrations
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/integrations/status | Any authenticated user |
| All other integration endpoints | DIRECTOR |
| POST /api/integrations/outlook/sync-event | DIRECTOR, MARKETER |

### Import
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| POST /api/import/preview | DIRECTOR |
| POST /api/import/physicians | DIRECTOR |
| POST /api/import/referrals | DIRECTOR |
| POST /api/import/verify-npis | DIRECTOR, MARKETER |

### API Keys (Public API)
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| All /api/api-keys endpoints | OWNER only |

### Goals & Templates
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/goals, /goals/progress | Any authenticated user |
| POST /api/goals | DIRECTOR |
| DELETE /api/goals/:id | DIRECTOR |
| GET /api/interaction-templates | Any authenticated user |
| POST/PATCH/DELETE /api/interaction-templates | DIRECTOR |

### Features (Scorecard, ROI, etc.)
| Endpoint | Roles (besides OWNER) |
|----------|----------------------|
| GET /api/physicians/:id/scorecard | Any authenticated user |
| GET /api/roi/providers | Any authenticated user |
| GET /api/leaderboard | DIRECTOR, ANALYST |
| GET /api/physicians/:id/stage-history | Any authenticated user |

## Client-Side Permissions

`client/src/lib/auth.tsx` exports a `hasPermission(role, action, entity)` function:

| Action | DIRECTOR | MARKETER | FRONT_DESK | ANALYST |
|--------|----------|----------|------------|---------|
| view | Yes | Yes | Yes | Yes |
| edit (physician) | Yes | Yes | No | No |
| edit (interaction) | Yes | Yes | No | No |
| edit (referral) | Yes | Yes | Yes | No |
| edit (other) | Yes | No | No | No |
| create (referral) | Yes | Yes | Yes | No |
| create (interaction) | Yes | Yes | No | No |
| create (other) | Yes | No | No | No |
| delete | Yes | No | No | No |
| manage_users | Yes | No | No | No |
| manage_settings | No | No | No | No |

**OWNER bypasses all checks** (returns `true` immediately).

## Location Scoping

### Current State

The `userLocationAccess` join table exists in the schema, linking users to specific locations. However, **location-based data filtering is NOT enforced in any route or query**.

Evidence:
- No route handler reads `userLocationAccess` to filter results
- `storage.ts` queries do not join against or filter by `userLocationAccess`
- All authenticated users see all data across all locations
- The table exists but is effectively unused

### What This Means

A FRONT_DESK user at Location A can see referrals, physicians, and analytics for Location B, C, etc. There is no row-level security based on location assignment.

## Identified Gaps

### 1. Location Scoping Not Enforced
**Severity: High**
The `userLocationAccess` table exists but is not used in any query. In an 8-location business, this means any user can see data for locations they shouldn't have access to.

### 2. Client/Server Permission Drift
**Severity: Medium**
The client-side `hasPermission()` function is hardcoded independently from server-side `requireRole()` calls. These can drift. For example:
- Client `hasPermission("MARKETER", "delete")` returns `false`
- But server-side comment deletion is `requireRole("OWNER", "DIRECTOR")` — consistent here, but there's no single source of truth

### 3. No Row-Level Ownership Checks
**Severity: Medium**
Users can edit/delete any record they have role-level access to, regardless of who created it. For example, a MARKETER can edit interactions created by a different MARKETER. Only OWNER/DIRECTOR restrictions on delete prevent cross-user data modification.

### 4. PATCH /api/tasks/:id Uses requireAuth Only
**Severity: Low**
Any authenticated user can update any task, including changing status or reassigning. No check that the user is the assignee.

### 5. Comment Edit Uses requireAuth Only
**Severity: Low**
`PATCH /api/physicians/:id/comments/:commentId` uses `requireAuth`, meaning any user can edit any comment, not just their own.

### 6. manage_settings Always Returns False
**Severity: Low**
The client-side `hasPermission(role, "manage_settings")` returns `false` for all roles including DIRECTOR. However, OWNER bypasses this check entirely. DIRECTOR has server-side access to some settings (ETL trigger, scheduled reports) that the client permission function doesn't reflect.

### 7. ANALYST Role Inconsistency
**Severity: Low**
ANALYST gets read access to exports and dashboards but is not included in `hasPermission()` for `edit` or `create` actions on any entity. This is correct behavior but the client-side navigation doesn't account for ANALYST-specific views well — the admin sidebar section shows items that ANALYST cannot access.
