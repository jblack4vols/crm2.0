# Local Development Setup

## Prerequisites

- Node.js 20+
- npm
- A PostgreSQL database (Neon free tier works well)

## 1. Clone and install

```bash
git clone <repo-url>
cd Code-Companion
npm install
```

## 2. Create your `.env` file

```bash
cp .env.example .env
```

Fill in the values:

| Variable | Description |
|---|---|
| `DATABASE_URL` | Postgres connection string. For Neon: go to https://console.neon.tech, create a project, copy the connection string. |
| `SESSION_SECRET` | Any random string, 16+ characters. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SEED_OWNER_PASSWORD` | (Optional) Password for the seeded owner account. |
| `SEED_USER_PASSWORD` | (Optional) Password for the seeded test user account. |

## 3. Push the database schema

```bash
npm run db:push
```

This uses Drizzle Kit to create all tables in your Neon database. Requires `DATABASE_URL` to be set.

## 4. Start the dev server

```bash
npm run dev
```

Opens on http://localhost:5000. Vite handles frontend HMR automatically.

## How it works

- `dotenv/config` is imported at the top of `server/index.ts`, which loads `.env` into `process.env` before anything else runs.
- On Replit, env vars are injected natively — the `.env` file simply doesn't exist and `dotenv` is a no-op.
- `cross-env` in the npm scripts ensures `NODE_ENV` is set correctly on Windows, macOS, and Linux.

## Notes

- `.env` is gitignored. Never commit secrets.
- The `db:push` script runs `drizzle-kit push` which applies schema changes without generating migration files.
- Full-text search indexes (`pg_trgm`) are created at server startup, not during `db:push`.
