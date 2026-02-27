# System Architecture

> Tristar 360° — Physician Relationship Management (PRM) for multi-location outpatient physical therapy

## Stack Overview

| Layer | Technology |
|-------|-----------|
| Client | React 18, Vite, TypeScript, Tailwind CSS, shadcn/ui, Wouter (routing), TanStack Query |
| Server | Express.js 5, TypeScript, tsx (dev runner), esbuild (production build) |
| ORM | Drizzle ORM (PostgreSQL dialect) |
| Database | PostgreSQL 16 (Neon serverless) |
| Session Store | connect-pg-simple (PostgreSQL-backed sessions) |
| Integrations | Microsoft Graph (Outlook/SharePoint), GoHighLevel, Custom webhooks |
| Cron | node-cron (in-process scheduling) |

## Directory Structure

```
├── client/                  # React SPA
│   └── src/
│       ├── components/      # UI components (shadcn/ui based)
│       ├── lib/             # auth.tsx, queryClient.ts
│       ├── pages/           # Route-level page components
│       └── hooks/           # Custom React hooks
├── server/
│   ├── index.ts             # Express entry point, HTTP server
│   ├── routes.ts            # Route registration, session/CSRF/security setup
│   ├── routes/              # Feature-specific route modules
│   ├── middleware/           # auth, CSRF, rate limiting, error handling, env validation
│   ├── storage.ts           # Data access layer (IStorage implementation)
│   ├── db.ts                # Drizzle + pg Pool connection, search index creation
│   ├── etl.ts               # Nightly ETL pipeline + cron scheduling
│   ├── outlook.ts           # Microsoft Graph email integration
│   ├── seed.ts              # Dev seed data
│   ├── static.ts            # Production static file serving
│   └── vite.ts              # Dev-mode Vite middleware
├── shared/
│   └── schema.ts            # Drizzle table definitions, Zod schemas, TypeScript types
├── script/
│   └── build.ts             # esbuild + Vite production build
└── docs/                    # Documentation
```

## Request Flow

### Client → Server

1. **Client** makes an API request via `apiRequest()` in `queryClient.ts`
2. CSRF token is read from the `csrf-token` cookie and sent as `x-csrf-token` header
3. TanStack Query manages caching (`staleTime: Infinity`, manual invalidation)

### Server Request Pipeline

```
Incoming Request
  │
  ├─ GET /health → 200 OK (bypasses all middleware)
  │
  ├─ express.json() (captures rawBody for webhook verification)
  ├─ express.urlencoded()
  ├─ Request logger (logs /api/* requests with status + duration)
  ├─ Readiness gate (503 if !appReady for non-health routes)
  │
  ├─ cookieParser()
  ├─ Security headers (X-Frame-Options, CSP, HSTS, etc.)
  ├─ express-session (PostgreSQL-backed via connect-pg-simple)
  ├─ apiLimiter (120 req/min for /api/*)
  ├─ csrfProtection (cookie-to-header double submit)
  │
  └─ Route handler
       ├─ requireAuth (checks session.userId)
       ├─ requireRole(...roles) (OWNER bypasses all role checks)
       └─ Business logic → storage.ts → Drizzle → PostgreSQL
```

### Public API Flow

Public API routes (`/api/public/*`) use a separate authentication path:
1. API key sent via `x-tristar-api-key` header
2. Key prefix lookup → bcrypt hash verification
3. Scope-based authorization (`["physicians:read", "referrals:write"]`)
4. CSRF is bypassed for API key requests
5. Separate rate limiter: 30 req/min

## Authentication

- **Mechanism**: Server-side sessions stored in PostgreSQL (`connect-pg-simple`)
- **Password hashing**: bcryptjs with 12 salt rounds
- **Session timeout**: 15 minutes (rolling, resets on activity)
- **Account lockout**: 10 failed attempts → 5-minute lockout
- **Password policy**: Min 8 chars, uppercase, lowercase, digit, special character
- **User approval workflow**: New registrations default to `PENDING` status; OWNER must approve
- **Force password change**: New users must change password on first login
- **Password reset**: Token-based flow with expiration

### Session Configuration

```
Cookie: httpOnly, secure (production), sameSite: lax
Rolling: true (extends on every request)
MaxAge: 15 minutes (SESSION_TIMEOUT_MS)
Store: PostgreSQL (auto-creates table)
```

## CSRF Protection

Custom implementation using cookie-to-header double submit pattern:

1. On GET requests: server sets `csrf-token` cookie (not httpOnly, so JS can read it)
2. On mutating requests: client reads cookie and sends value as `x-csrf-token` header
3. Server compares cookie value to header value
4. Bypassed for: API key requests, `/api/public/*` routes

## Rate Limiting

| Limiter | Window | Max Requests | Applied To |
|---------|--------|-------------|-----------|
| loginLimiter | 15 min | 10 | `/api/auth/login` |
| apiLimiter | 1 min | 120 | `/api/*` |
| publicApiLimiter | 1 min | 30 | `/api/public/*` |

## Security Headers

Applied globally via middleware in `routes.ts`:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Content-Security-Policy: default-src 'self'; ...`
- `Strict-Transport-Security` (production only)

## Server Startup Sequence

1. `dotenv/config` loads `.env` file
2. `validateEnv()` checks required env vars via Zod
3. HTTP server starts listening on configured port
4. `/health` endpoint available immediately (for deployment health checks)
5. Non-health routes return 503 until initialization completes (`appReady` flag)
6. `registerRoutes()` sets up session, security middleware, all route modules
7. Global error handler attached
8. Static file serving (production) or Vite dev middleware (development)
9. `appReady = true` — all routes now serve normally
10. `ensureSearchIndexes()` creates GIN/B-tree indexes (non-blocking)
11. `seed()` runs dev seed data (non-blocking)
12. `scheduleETL()` starts cron jobs

## ETL Pipeline

The ETL system (`server/etl.ts`) runs as in-process cron jobs:

| Job | Schedule | Description |
|-----|----------|-------------|
| ETL | Nightly (configurable, default 2:00 AM) | Computes physician/location/territory monthly summaries, tiering scores, auto-updates relationship stages |
| Overdue task digest | Weekdays (configurable, default 7:00 AM) | Emails users about their overdue tasks |
| Scheduled reports | Daily (configurable, default 6:30 AM) | Generates and emails CSV reports |
| User inactivity check | Mondays 8:00 AM | Alerts admins about users inactive >7 days |

### ETL Computation

- **Incremental mode**: Only recomputes months with data changes since last run
- **Physician monthly summaries**: referral counts, arrival rates, revenue, commercial mix, 3-month growth rate
- **Tier scoring**: Weighted composite score (revenue 40%, trend 20%, conversion 20%, payer mix 20%) → A/B/C/D labels
- **Location summaries**: referral counts, revenue, referral dependency ratio (top-5 physician concentration), risk score
- **Territory summaries**: aggregated referral and revenue data per territory
- **Stage auto-transitions**: Active (referrals in 90 days), At Risk (90-180 days only), Inactive (>180 days)
- **Provider alerts**: Emails OWNER/DIRECTOR when top-tier providers decline >30% or reactivate

## Hosting Assumptions

Evidence from code:
- `process.env.REPL_ID`, `REPL_SLUG`, `REPL_OWNER`, `REPLIT_DEV_DOMAIN`, `REPLIT_DOMAINS` — originally built for Replit deployment
- `reusePort: true` conditionally enabled only when `REPL_ID` is set (Replit autoscale)
- Default app URL fallback: `https://tristar360.replit.app`
- Build script (`script/build.ts`) bundles server with esbuild to `dist/index.cjs`, client with Vite to `dist/public/`
- PostgreSQL hosted on Neon (connection string pattern: `ep-*.neon.tech`)
- No Docker, Kubernetes, or container configuration present
- Trust proxy enabled (`app.set("trust proxy", 1)`) for reverse proxy environments
