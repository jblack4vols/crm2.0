# Data Model

> All tables defined in `shared/schema.ts` using Drizzle ORM for PostgreSQL.
> All IDs are UUIDs (varchar(36), `gen_random_uuid()`).

## Entity-Relationship Overview

```
users ──┬── interactions ──── physicians ──── territories
        ├── tasks ─────────── physicians
        ├── calendarEvents ── physicians, locations
        ├── referrals ─────── physicians, locations
        ├── physicianComments ─ physicians
        ├── physicianFavorites ─ physicians
        ├── apiKeys
        ├── goals
        ├── interactionTemplates
        └── auditLogs

locations ── referrals
           ── collections ── physicians
           ── calendarEvents
           ── userLocationAccess ── users

physicians ── physicianMonthlySummary
territories ── territoryMonthlySummary
locations ── locationMonthlySummary

integrationConfigs ── integrationSyncLogs
```

## Enums

| Enum | Values |
|------|--------|
| user_role | OWNER, DIRECTOR, MARKETER, FRONT_DESK, ANALYST |
| physician_status | PROSPECT, ACTIVE, INACTIVE |
| relationship_stage | NEW, DEVELOPING, STRONG, AT_RISK |
| priority | LOW, MEDIUM, HIGH |
| interaction_type | VISIT, CALL, EMAIL, EVENT, LUNCH, OTHER |
| referral_status | RECEIVED, SCHEDULED, EVAL_COMPLETED, DISCHARGED, LOST |
| payer_type | COMMERCIAL, MEDICARE, MEDICAID, CASH, OTHER |
| task_status | OPEN, DONE |
| event_type | MEETING, LUNCH, OFFICE_VISIT, CALL, CONFERENCE, OTHER |
| approval_status | PENDING, APPROVED, REJECTED |
| tier_label | A, B, C, D |
| integration_type | GOHIGHLEVEL, CUSTOM_API, MICROSOFT |
| integration_status | DISCONNECTED, CONNECTED, ERROR |
| goal_scope | TERRITORY, LOCATION |

## Core Tables

### users
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| name | text | NOT NULL |
| email | text | NOT NULL, UNIQUE |
| password | text | bcrypt hash |
| role | user_role | Default: MARKETER |
| approvalStatus | approval_status | Default: APPROVED |
| failedLoginAttempts | integer | Default: 0 |
| lockedUntil | timestamp | Account lockout expiry |
| lastLoginAt | timestamp | |
| passwordChangedAt | timestamp | |
| forcePasswordChange | boolean | Default: true |
| passwordResetToken | text | For forgot-password flow |
| passwordResetExpires | timestamp | |
| createdAt, updatedAt | timestamp | |

### locations
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| name | text | NOT NULL |
| address | text | NOT NULL |
| city | text | NOT NULL |
| state | text | NOT NULL |
| phone | text | |
| isActive | boolean | Default: true |
| createdAt, updatedAt | timestamp | |

### userLocationAccess
Join table for user ↔ location scoping.

| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| userId | varchar(36) FK → users | NOT NULL |
| locationId | varchar(36) FK → locations | NOT NULL |

**Note**: This table exists in the schema but is not enforced in queries. See `docs/permissions.md` for details.

### physicians
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| firstName, lastName | text | NOT NULL |
| credentials | text | e.g. "MD", "DO" |
| specialty | text | |
| npi | text | National Provider Identifier |
| practiceName | text | |
| primaryOfficeAddress, city, state, zip | text | |
| phone, fax, email | text | |
| latitude, longitude | real | For geographic features |
| status | physician_status | Default: PROSPECT |
| relationshipStage | relationship_stage | Default: NEW |
| priority | priority | Default: MEDIUM |
| referralSourceAttribution | text | |
| territoryId | varchar(36) | FK not enforced in schema |
| assignedOwnerId | varchar(36) FK → users | |
| lastInteractionAt | timestamp | |
| nextFollowUpAt | timestamp | |
| notes | text | |
| tags | text[] | PostgreSQL array |
| customFields | jsonb | `Record<string, string>` |
| deletedAt | timestamp | Soft delete |
| createdAt, updatedAt | timestamp | |

**Schema-level indexes**: `(lastName, firstName)`, `(status, relationshipStage, priority)`

### interactions
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| physicianId | varchar(36) FK → physicians | NOT NULL |
| locationId | varchar(36) FK → locations | |
| userId | varchar(36) FK → users | NOT NULL |
| type | interaction_type | NOT NULL |
| occurredAt | timestamp | NOT NULL |
| summary | text | NOT NULL |
| nextStep | text | |
| followUpDueAt | timestamp | |
| deletedAt | timestamp | Soft delete |
| createdAt, updatedAt | timestamp | |

**Schema-level indexes**: `(physicianId)`, `(userId)`, `(occurredAt)`

### referrals
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| physicianId | varchar(36) FK → physicians | |
| locationId | varchar(36) FK → locations | NOT NULL |
| referringProviderName | text | For unlinked referrals |
| referringProviderNpi | text | |
| referralDate | date | NOT NULL |
| patientAccountNumber | text | |
| patientInitialsOrAnonId | text | |
| patientFullName | text | |
| patientDob | date | |
| patientPhone | text | |
| caseTitle | text | |
| caseTherapist | text | |
| dateOfInitialEval | date | |
| referralSource | text | |
| dischargeDate | date | |
| dischargeReason | text | |
| scheduledVisits, arrivedVisits | integer | Default: 0 |
| discipline | text | |
| primaryInsurance | text | |
| primaryPayerType | text | Free-text payer type |
| dateOfFirstScheduledVisit | date | |
| dateOfFirstArrivedVisit | date | |
| createdToArrived | integer | Days from creation to first arrived visit |
| payerType | payer_type | Enum payer type |
| diagnosisCategory | text | |
| customFields | jsonb | `Record<string, string>` |
| status | referral_status | Default: RECEIVED |
| valueEstimate | real | Revenue estimate |
| externalId | text | UNIQUE — for import dedup |
| deletedAt | timestamp | Soft delete |
| createdAt, updatedAt | timestamp | |

**Schema-level indexes**: `(physicianId)`, `(locationId)`, `(referralDate)`, `(status)`, `(patientAccountNumber)`, UNIQUE `(externalId)`

### tasks
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| physicianId | varchar(36) FK → physicians | NOT NULL |
| assignedToUserId | varchar(36) FK → users | NOT NULL |
| dueAt | timestamp | NOT NULL |
| priority | priority | Default: MEDIUM |
| status | task_status | Default: OPEN |
| description | text | NOT NULL |
| createdAt, updatedAt | timestamp | |

**Schema-level indexes**: `(assignedToUserId)`, `(status)`, `(dueAt)`, `(physicianId)`

### calendarEvents
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | UUID |
| title | text | NOT NULL |
| description | text | |
| eventType | event_type | Default: MEETING |
| startAt, endAt | timestamp | NOT NULL |
| locationId | varchar(36) FK → locations | |
| physicianId | varchar(36) FK → physicians | |
| practiceName | text | |
| organizerUserId | varchar(36) FK → users | NOT NULL |
| outlookEventId | text | Microsoft Graph sync |
| meetingUrl | text | |
| allDay | boolean | Default: false |
| completed | boolean | Default: false |
| createdAt, updatedAt | timestamp | |

**Schema-level indexes**: `(startAt, endAt)`, `(physicianId)`, `(locationId)`

## Analytics / ETL Tables

### physicianMonthlySummary
Computed by ETL. One row per physician per month.

| Column | Type | Notes |
|--------|------|-------|
| physicianId | varchar(36) FK → physicians | NOT NULL |
| month | date | NOT NULL |
| referralsCount | integer | |
| scheduledCount, evaluatedCount, arrivedCount | integer | Funnel stages |
| arrivalRate | real | arrivedCount / scheduledCount |
| totalVisitsGenerated | integer | |
| revenueGenerated | numeric(12,2) | |
| revenuePerReferral | numeric(12,2) | |
| commercialMixPct | real | Percent of referrals with commercial payer |
| growthRate3mo | real | 3-month referral growth rate |
| tierScore | real | Weighted composite score |
| tierLabel | tier_label | A/B/C/D based on thresholds |

**Unique constraint**: `(physicianId, month)`

### territoryMonthlySummary
| Column | Type | Notes |
|--------|------|-------|
| territoryId | varchar(36) FK → territories | NOT NULL |
| month | date | NOT NULL |
| referralsCount, totalVisits | integer | |
| revenueTotal | numeric(12,2) | |
| revenuePerRep, visitsPerRep | numeric/integer | |

**Unique constraint**: `(territoryId, month)`

### locationMonthlySummary
| Column | Type | Notes |
|--------|------|-------|
| locationId | varchar(36) FK → locations | NOT NULL |
| month | date | NOT NULL |
| referralsCount, totalVisits | integer | |
| revenueTotal | numeric(12,2) | |
| referralDependencyRatio | real | Top-5 physician concentration |
| riskScore | real | Composite: 60% dependency + 40% decline signal |

**Unique constraint**: `(locationId, month)`

### tieringWeights
Single-row configuration for tier scoring weights.

| Column | Type | Default |
|--------|------|---------|
| revenueWeight | real | 0.4 |
| trendWeight | real | 0.2 |
| conversionWeight | real | 0.2 |
| payerMixWeight | real | 0.2 |
| tierAThreshold | real | 0.8 |
| tierBThreshold | real | 0.5 |
| tierCThreshold | real | 0.2 |

## Supporting Tables

### territories
| Column | Type | Notes |
|--------|------|-------|
| id | varchar(36) PK | |
| name | text | NOT NULL |
| repUserId | varchar(36) FK → users | Assigned sales rep |

### collections
Revenue collections linked to physician + location + date.

| Column | Type | Notes |
|--------|------|-------|
| physicianId | varchar(36) FK → physicians | |
| locationId | varchar(36) FK → locations | |
| collectionDate | date | NOT NULL |
| amount | numeric(12,2) | NOT NULL |
| payerType | payer_type | |

### goals
Monthly referral/revenue targets scoped to territory or location.

| Column | Type | Notes |
|--------|------|-------|
| month | date | NOT NULL |
| scopeType | goal_scope | TERRITORY or LOCATION |
| scopeId | varchar(36) | Territory or location ID |
| targetReferrals | integer | |
| targetRevenue | numeric(12,2) | |

**Unique constraint**: `(month, scopeType, scopeId)`

### auditLogs
| Column | Type | Notes |
|--------|------|-------|
| userId | varchar(36) FK → users | |
| action | text | e.g. "login", "create", "update" |
| entity | text | e.g. "physician", "referral" |
| entityId | text | |
| timestamp | timestamp | |
| detailJson | json | |
| ipAddress | text | |
| userAgent | text | |

### physicianComments
Thread-style comments on physician records.

### physicianFavorites
Per-user physician bookmarks. **Unique constraint**: `(userId, physicianId)`

### physicianStageHistory
Tracks relationship stage transitions with timestamp, changed_by, and reason.

### interactionTemplates
Reusable templates for common interaction types (OWNER/DIRECTOR managed).

### scheduledReports
Configurable recurring report delivery (weekly/monthly CSV exports via email).

## Integration Tables

### integrationConfigs
Configuration for external integrations (GoHighLevel, Microsoft, Custom API).

### apiKeys
Public API authentication. Stores hashed keys with prefix, scopes, expiration.

### integrationSyncLogs
Records of integration sync operations (direction, status, records processed/failed).

### sharepointSyncStatus
Tracks SharePoint list sync state per entity.

### appSettings
Key-value store for application settings (ETL schedule times, audit retention, etc.).

## Indexes

### Schema-Defined Indexes (in Drizzle table definitions)
Created automatically by `drizzle-kit push`:
- physicians: `(lastName, firstName)`, `(status, relationshipStage, priority)`
- interactions: `(physicianId)`, `(userId)`, `(occurredAt)`
- referrals: `(physicianId)`, `(locationId)`, `(referralDate)`, `(status)`, `(patientAccountNumber)`, UNIQUE `(externalId)`
- tasks: `(assignedToUserId)`, `(status)`, `(dueAt)`, `(physicianId)`
- calendarEvents: `(startAt, endAt)`, `(physicianId)`, `(locationId)`
- collections: `(physicianId, collectionDate)`, `(locationId, collectionDate)`
- physicianMonthlySummary: UNIQUE `(physicianId, month)`, `(month)`, `(tierLabel)`
- territoryMonthlySummary: UNIQUE `(territoryId, month)`, `(month)`
- locationMonthlySummary: UNIQUE `(locationId, month)`, `(month)`
- goals: UNIQUE `(month, scopeType, scopeId)`, `(month)`
- physicianFavorites: UNIQUE `(userId, physicianId)`
- physicianStageHistory: `(physicianId)`, `(changedAt)`
- auditLogs: `(userId)`, `(timestamp)`, `(entity, action)`

### Runtime Indexes (created by `ensureSearchIndexes()` in `db.ts`)
Created at server startup via raw SQL, requires `pg_trgm` extension:

**GIN trigram indexes** (fuzzy search):
- `physicians.first_name`, `physicians.last_name`, `physicians.practice_name`, `physicians.city`
- `referrals.referring_provider_name`, `referrals.patient_full_name`

**Additional B-tree / partial indexes**:
- `physicians.npi` (WHERE NOT NULL), `physicians.last_name`, `physicians.status`, `physicians.relationship_stage`
- `physicians.territory_id` (WHERE NOT NULL), `physicians.assigned_owner_id` (WHERE NOT NULL)
- `physicians.deleted_at` (WHERE NULL — active records only)
- `referrals.deleted_at` (WHERE NULL), `referrals.patient_account_number` (WHERE NOT NULL)
- `users.email`, `users.approval_status`, `users.password_reset_token` (WHERE NOT NULL)
- `locations.name`, `territories.name`
- Monthly summary composite indexes for physician, territory, location lookups

## Soft Delete Pattern

Three tables use soft deletes via `deletedAt` timestamp:
- **physicians**: Filtered with `WHERE deleted_at IS NULL` in most queries
- **referrals**: Same pattern
- **interactions**: Same pattern

Soft-deleted records can be restored via dedicated restore endpoints.

## Validation

Insert schemas are generated from Drizzle table definitions via `drizzle-zod`:
- `insertUserSchema`, `insertPhysicianSchema`, `insertReferralSchema`, etc.
- Auto-omit: `id`, `createdAt`, `updatedAt` (and other server-managed fields)
- `registerSchema` and `passwordSchema` add explicit password complexity rules
- `loginSchema` validates email format and non-empty password
