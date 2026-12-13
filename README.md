# Gatherly — Event Management & Ticket Booking Platform

Gatherly is a full-stack TypeScript web application for browsing upcoming events, reserving tickets with database-level concurrency safety, managing personal bookings, and administering events.

- **Live Frontend (Vercel):** https://gatherly-frontend-dusky.vercel.app/
- **Live Backend API (Render):** https://gatherly-uht6.onrender.com (`GET /health`)

---

## Table of Contents

- [Features](#features)
- [Architecture & Technology Stack](#architecture--technology-stack)
- [Backend & Frontend Structure](#backend--frontend-structure)
- [Database Schema Overview](#database-schema-overview)
- [API Endpoint Reference](#api-endpoint-reference)
- [Prerequisites & Installation](#prerequisites--installation)
- [Environment Configuration](#environment-configuration)
- [Local PostgreSQL, Migration & Admin Seed](#local-postgresql-migration--admin-seed)
- [Running the Application](#running-the-application)
- [Running Tests & Builds](#running-tests--builds)
- [Verified Test Results](#verified-test-results)
- [Known Limitations & Open Deliverables](#known-limitations--open-deliverables)
- [My AI Usage](#my-ai-usage)

---

## Features

- **Authentication & Security:**
  - Public customer registration (`POST /api/auth/register`) and login (`POST /api/auth/login`) with strict input validation and unknown-field mass-assignment rejection (`D-06`).
  - Passwords hashed with `bcrypt` (cost `12` in production; `4` in test config, verified by unit test `D-33`).
  - HS256 JWT issuance and verification via `jose` with explicit algorithm allow-list (`D-09`), 1-hour expiry, and `>= 32`-byte secret validation at startup.
  - Default-deny authentication on `/api/events*` and `/api/bookings*` (`D-10`), plus fresh PostgreSQL role lookup on every request for admin routes (`D-11`).
  - Independent in-memory rate limiters for login (5 / 15m) and registration (5 / 1h) (`D-16`, `D-20`, `D-21`), explicit trusted-proxy configuration (`D-29`), `helmet()` headers, and `Cache-Control: no-store` on all responses (`D-27`, `D-28`).
  - Idempotent CLI admin seed script (`npm run seed:admin`).
- **Events & Search:**
  - Upcoming events listing (`starts_at > statement_timestamp()`, `D-40`), including sold-out events.
  - Case-insensitive search on name and venue (`ILIKE` with `%`, `_`, and `\` escaped), exact category, inclusive date range, and inclusive INR paise price range (`D-41`).
  - Admin event creation, partial updates (with `seatsTotal`/`seatsAvailable` disallowed on general updates `D-45`, past-start rejection, and start-time lock when confirmed bookings exist `D-43`), atomic add-seats, and deletion blocked if any booking exists (`D-44`).
- **Bookings & Concurrency:**
  - Transactional ticket booking using a single conditional `UPDATE ... RETURNING` with database `statement_timestamp()` (`D-37`), preventing overselling under concurrent requests (`D-36`).
  - Immutable booking snapshots (`eventName`, `eventVenue`, `eventStartsAt`, `unitPricePaise`, `totalPricePaise`).
  - Monetary values stored as PostgreSQL `BIGINT` paise and returned as decimal strings (`D-24`, `D-25`, `D-50`).
  - `GET /api/bookings/me` and owner-only atomic cancellation before event start (`CONFIRMED -> CANCELLED` restoring seats once in the same transaction, returning `404` to non-owners `D-38`).
- **Frontend SPA:**
  - Responsive React + Vite + Tailwind CSS v4 interface storing JWTs strictly in memory (`D-12`, no `localStorage` or `sessionStorage`).
  - Registration, Login, Upcoming Events dashboard with filters, Event Details & Booking flow, My Bookings with accessible cancellation dialog, and Admin Dashboard (create, edit, add seats, delete) with route protection.

---

## Architecture & Technology Stack

| Layer | Technology |
|---|---|
| Backend Runtime & Framework | Node.js `v22`, TypeScript, Express `5` |
| Database & ORM | PostgreSQL `16`, Prisma `7.10.1` (`@prisma/adapter-pg` + `pg`) |
| Validation, Auth & Security | Zod, `jose` (HS256 JWT), `bcrypt`, `helmet`, `express-rate-limit` |
| Frontend SPA | React `19`, Vite `7`, TypeScript, Tailwind CSS `4`, React Router `7`, `lucide-react` |
| Testing | Vitest, Supertest, React Testing Library, JSDOM |

```mermaid
flowchart LR
  SPA["React + Vite SPA\n(In-memory JWT, D-12)"] -->|"/api/* (Vite proxy in dev)"| API["Express 5 API\nHelmet + no-store + Rate Limiters"]
  API --> AuthMW["JWT Verify (jose HS256)\n+ DB Role Lookup (D-11)"]
  AuthMW --> Routes["Auth / Events / Bookings Modules"]
  Routes -->|"Prisma 7 + @prisma/adapter-pg\nConditional SQL & Transactions"| PG[("PostgreSQL 16\nusers, events, bookings")]
```

Architectural decisions (`D-01`–`D-50`) and Slice 1 specifications are documented in:
- [`docs/architecture/decision-register.md`](docs/architecture/decision-register.md)
- [`docs/specs/slice-1-authentication.md`](docs/specs/slice-1-authentication.md)

---

## Backend & Frontend Structure

```text
.
├── prisma/
│   ├── schema.prisma                         # User, Event, Booking models & enums
│   └── migrations/                           # Hand-audited SQL migrations + CHECK constraints
├── scripts/prisma.mjs                        # Fail-closed Prisma CLI wrapper for *_test DBs
├── src/
│   ├── app.ts                                # Express 5 app factory (D-32)
│   ├── config.ts                             # Zod-validated env config & production defaults
│   ├── server.ts                             # Production server entrypoint
│   ├── db/client.ts                          # PrismaPg client factory
│   ├── lib/                                  # Centralized errors, logger, shared validators
│   ├── middleware/                           # Auth/role check, rate limits, JSON/error/request logging
│   ├── modules/
│   │   ├── auth/                             # Validation, jose JWT, auth routes, idempotent admin seed
│   │   ├── events/                           # Validation, BIGINT->string mapper, events CRUD/search
│   │   └── bookings/                         # Validation, BIGINT->string mapper, transactional bookings
│   └── scripts/seedAdmin.ts                  # CLI entrypoint for admin seed
├── tests/
│   ├── unit/                                 # Pure unit tests (validation, JWT, config, errors, DB guard)
│   ├── integration/                          # Real PostgreSQL + Supertest suites (DB, auth, events, bookings)
│   └── support/                              # Fail-closed test DB guard, truncate helper, test app helpers
├── frontend/
│   ├── vite.config.ts                        # Vite dev server (/api proxy) & Vitest/JSDOM config
│   └── src/
│       ├── auth/AuthContext.tsx              # In-memory JWT session state (D-12)
│       ├── lib/                              # Typed fetch client + BigInt money/date formatters
│       ├── components/                       # Layout, Alert, ConfirmDialog, RequireAuth/RequireAdmin
│       ├── pages/                            # Login, Register, Events, EventDetail, MyBookings, Admin
│       └── test/                             # React Testing Library & formatter tests
├── docs/                                     # Decision register, specs, runbooks, evidence
└── prompts/                                  # Unedited AI session exports & disclosure
```

---

## Database Schema Overview

1. **`users`** (`Role` enum `user_role`: `CUSTOMER`, `ADMIN`)
   - `id` (`UUID`, DB `gen_random_uuid()`), `name` (`VARCHAR(100)`), `email` (`VARCHAR(254)` unique), `password_hash` (`TEXT`), `role`, `created_at` (`TIMESTAMPTZ`).
   - Constraints: `users_email_lowercase_check`, `users_email_no_whitespace_check`, `users_name_length_check`.
2. **`events`**
   - `id` (`UUID`), `code` (`VARCHAR(64)`), `code_key` (`VARCHAR(64)` unique, lowercased for case-insensitive uniqueness), `name`, `venue`, `category`, `description`, `starts_at` (`TIMESTAMPTZ`), `price_paise` (`BIGINT`), `seats_total` (`INT`), `seats_available` (`INT`), `created_at`, `updated_at`.
   - Constraints: non-empty trimmed strings, normalized `code_key`, `price_paise BETWEEN 0 AND 100000000`, `seats_total >= 1`, `0 <= seats_available <= seats_total`.
3. **`bookings`** (`BookingStatus` enum `booking_status`: `CONFIRMED`, `CANCELLED`)
   - `id` (`UUID`), `user_id` (`FK -> users ON DELETE RESTRICT`), `event_id` (`FK -> events ON DELETE RESTRICT`), `quantity` (`INT`), `unit_price_paise` (`BIGINT`), `total_price_paise` (`BIGINT`), `event_name`, `event_venue`, `event_starts_at`, `status`, `booked_at`, `cancelled_at`.
   - Constraints: `quantity >= 1`, `unit_price_paise >= 0`, `total_price_paise = unit_price_paise * quantity`, `cancelled_at` non-null iff `status = 'CANCELLED'`.

---

## API Endpoint Reference

All error responses follow `{ "error": { "code": string, "message": string, "details"?: [{ "field": string, "message": string }] } }`.
All responses include `Cache-Control: no-store`. Monetary values are returned as decimal strings in paise (e.g. `"49950"`).

### Public Auth Endpoints (`/api/auth`)

| Method & Path | Auth | Request Body | Success | Key Error Codes |
|---|---|---|---|---|
| `POST /api/auth/register` | Public (rate-limited: 5/hr) | `{ name, email, password }` | `201 { user }` | `400 VALIDATION_ERROR` / `MALFORMED_JSON`, `409 EMAIL_TAKEN`, `413`, `415`, `429 RATE_LIMITED`, `503` |
| `POST /api/auth/login` | Public (rate-limited: 5/15m) | `{ email, password }` | `200 { token, expiresAt }` | `400 VALIDATION_ERROR` / `MALFORMED_JSON`, `401 INVALID_CREDENTIALS`, `415`, `429 RATE_LIMITED`, `503` |

### Protected Events Endpoints (`/api/events`)

| Method & Path | Role | Purpose / Body / Query | Success | Key Error Codes |
|---|---|---|---|---|
| `GET /api/events` | Any authenticated | Upcoming events (`startsAt > now`). Query: `q`, `category`, `startsFrom`, `startsTo`, `minPricePaise`, `maxPricePaise` | `200 { events }` | `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `503` |
| `GET /api/events/:id` | Any authenticated | Get event by UUID | `200 { event }` | `400`, `401`, `404 EVENT_NOT_FOUND` |
| `POST /api/events` | `ADMIN` (DB-checked) | `{ code, name, venue, category, description?, startsAt, pricePaise, seatsTotal }` | `201 { event }` | `400`, `401`, `403 FORBIDDEN`, `409 EVENT_CODE_TAKEN` |
| `PATCH /api/events/:id` | `ADMIN` (DB-checked) | Partial `{ code, name, venue, category, description, startsAt, pricePaise }` (no seat fields) | `200 { event }` | `400`, `401`, `403`, `404`, `409 EVENT_CODE_TAKEN` / `EVENT_HAS_CONFIRMED_BOOKINGS` |
| `POST /api/events/:id/seats` | `ADMIN` (DB-checked) | `{ additionalSeats }` | `200 { event }` | `400`, `401`, `403`, `404` |
| `DELETE /api/events/:id` | `ADMIN` (DB-checked) | Deletes event if zero bookings exist | `204` | `400`, `401`, `403`, `404`, `409 EVENT_HAS_BOOKINGS` |

### Protected Bookings Endpoints (`/api/bookings`)

| Method & Path | Role | Purpose / Body | Success | Key Error Codes |
|---|---|---|---|---|
| `POST /api/bookings` | Any authenticated | `{ eventId, quantity }` — atomic reservation | `201 { booking }` | `400`, `401`, `404 EVENT_NOT_FOUND`, `409 EVENT_ALREADY_STARTED` / `INSUFFICIENT_SEATS` |
| `GET /api/bookings/me` | Any authenticated | List authenticated user's bookings | `200 { bookings }` | `401` |
| `GET /api/bookings/:id` | Owner only | Fetch booking (returns `404` to non-owners) | `200 { booking }` | `400`, `401`, `404 BOOKING_NOT_FOUND` |
| `POST /api/bookings/:id/cancel` | Owner only | Atomic cancellation before start, restores seats | `200 { booking }` | `400`, `401`, `404 BOOKING_NOT_FOUND`, `409 BOOKING_ALREADY_CANCELLED` / `EVENT_ALREADY_STARTED` |

---

## Prerequisites & Installation

- **Node.js:** `v22` (verified with `v22.23.3`) and `npm`
- **PostgreSQL:** `16.x` running locally
- **C/C++ build tools** (e.g., Xcode Command Line Tools on macOS for `bcrypt` native bindings)

Install backend and frontend dependencies:

```sh
npm install
npm --prefix frontend install
```

---

## Environment Configuration

Copy `.env.example` to `.env` (for runtime) and `.env.test` (for integration tests) and fill in local credentials:

```sh
cp .env.example .env
```

Generate a cryptographically strong HS256 `JWT_SECRET` (minimum 32 UTF-8 bytes required; startup fails if shorter):

```sh
openssl rand -base64 32
```

### Variables Summary

| Variable | Purpose | Notes |
|---|---|---|
| `PORT` | API HTTP port | Default `3000` |
| `DATABASE_URL` | Runtime PostgreSQL connection URL | Used by `src/server.ts` and `npm run seed:admin` |
| `TEST_DATABASE_URL` | Integration test database URL | Must use `localhost`/`127.0.0.1`/`::1`, no query params, and DB name ending in `_test` |
| `JWT_SECRET` | HS256 signing key | Required, `>= 32` UTF-8 bytes |
| `JWT_EXPIRES_IN_SECONDS` | JWT lifetime | Default `3600` (1 hour) |
| `BCRYPT_COST` | Password hash cost | Default `12` in production |
| `LOGIN_RATE_LIMIT_MAX` / `_WINDOW_MINUTES` | Login rate limit | Default `5` per `15` minutes |
| `REGISTRATION_RATE_LIMIT_MAX` / `_WINDOW_MINUTES` | Registration rate limit | Default `5` per `60` minutes |
| `TRUSTED_PROXIES` | Reverse-proxy trust setting | Empty by default (`false` in local dev); set `1` on Render to trust 1 reverse-proxy hop, or specify proxy IPs/CIDRs |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin seed inputs | Used only by `npm run seed:admin` |

---

## Local PostgreSQL, Migration & Admin Seed

Create local databases and least-privilege roles (example for local setup):

```sql
CREATE ROLE gatherly_app WITH LOGIN PASSWORD 'REPLACE_WITH_PASSWORD';
CREATE DATABASE gatherly OWNER gatherly_app;

CREATE ROLE gatherly_test_app WITH LOGIN PASSWORD 'REPLACE_WITH_TEST_PASSWORD';
CREATE DATABASE gatherly_test OWNER gatherly_test_app;
```

### For the test database (`gatherly_test`, guarded by `scripts/prisma.mjs`)

```sh
npm run db:generate:test
npm run db:test -- migrate deploy
npm run db:test -- migrate status
```

### For the development/runtime database (`DATABASE_URL` in `.env`)

```sh
node --env-file-if-exists=.env ./node_modules/prisma/build/index.js generate
node --env-file-if-exists=.env ./node_modules/prisma/build/index.js migrate deploy
```

### Idempotent Admin Seed

Build first, then run the seed script (never run automatically on app startup):

```sh
npm run build
npm run seed:admin
```

- Creates the `ADMIN` account if absent (exit `0`).
- No-ops if already `ADMIN` (exit `0`).
- Refuses to overwrite or auto-promote an existing `CUSTOMER` account (non-zero exit; requires manual DB promotion).

---

## Running the Application

Start the backend API (in terminal 1):

```sh
npm run build
npm start
```

Start the frontend Vite dev server (in terminal 2, proxies `/api/*` to `http://localhost:3000`):

```sh
npm --prefix frontend run dev
```

Open `http://localhost:5173` in your browser.

---

## Running Tests & Builds

```sh
# Backend unit tests
npm run test:unit

# Backend integration tests (requires .env.test pointing to local *_test PostgreSQL DB)
npm run test:integration

# Backend strict TypeScript check & production build (runs Prisma Client generation + tsc)
npx tsc --noEmit
npm run build

# Frontend React Testing Library tests, typecheck & production build
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

---

## Production Deployment (Render Backend + Vercel Frontend)

### Backend on Render (Free Web Service + Managed/Neon PostgreSQL)

- **Verified Backend Service URL:** `https://gatherly-uht6.onrender.com` (`GET /health` verified returning `200 {"status":"ok"}`)
- **Root Directory:** `.` (repository root)
- **Build Command:**
  ```sh
  npm ci --include=dev && npm run build
  ```
  (`--include=dev` ensures `prisma` and `typescript` install even if `NODE_ENV=production` is set; `npm run build` runs `scripts/build.mjs` to generate Prisma Client before compiling `dist/`.)
- **Start Command:**
  ```sh
  npx prisma migrate deploy && npm start
  ```
  (On Render's free tier without a separate pre-deploy hook, chaining `npx prisma migrate deploy` ensures pending migrations apply before starting `dist/server.js`.)
- **Health Check Path:** `/health` (returns HTTP `200` `{ "status": "ok" }` without requiring auth or database access).
- **Required Render Environment Variables:**
  - `DATABASE_URL` — PostgreSQL connection string (with SSL enabled if required by your provider, e.g., Neon).
  - `JWT_SECRET` — Random secret of at least 32 UTF-8 bytes (`openssl rand -base64 32`).
  - `TRUSTED_PROXIES=1` — Trusts only the single Render reverse-proxy hop so rate limiting uses the real client IP without trusting spoofed leftmost `X-Forwarded-For` headers (blanket values like `true` or `*` are rejected at startup).
- **Initial Admin Seed:** Render's free tier does not provide interactive shell access. Run `npm run build && npm run seed:admin` once from your local machine with `DATABASE_URL`, `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` pointing to the production database.

### Frontend on Vercel (Same-Origin `/api` Rewrite, No CORS Needed)

- **Verified Frontend URL:** `https://gatherly-frontend-dusky.vercel.app/` (`GET /` verified `200` serving the built SPA, and `GET /api/events` verified `401 UNAUTHENTICATED` proxied from Render)
- **Vercel Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **API Proxy Rewrite (`frontend/vercel.json`):**
  [`frontend/vercel.json`](frontend/vercel.json) is configured to rewrite `/api/:path*` to `https://gatherly-uht6.onrender.com/api/:path*` and fall back SPA routes `/(.*)` to `/index.html`, keeping browser API requests same-origin so no backend CORS configuration is required.

---

## Verified Test Results

All checks below were executed on the final repository state:

| Check | Command | Result |
|---|---|---|
| Backend Unit Suite | `npm run test:unit` | **8 test files, 116/116 passed** |
| Backend Integration Suite (`gatherly_test`) | `npm run test:integration` | **9 test files, 46/46 passed** |
| Backend Typecheck | `npx tsc --noEmit` | **Passed (0 errors)** |
| Backend Production Build | `npm run build` | **Passed** |
| Prisma Migration Status (`gatherly_test`) | `npm run db:test -- migrate status` | **2/2 migrations applied, schema up to date** |
| Frontend Test Suite (RTL + Vitest) | `npm --prefix frontend test` | **4 test files, 11/11 passed** |
| Frontend Typecheck | `npm --prefix frontend run typecheck` | **Passed (0 errors)** |
| Frontend Production Build | `npm --prefix frontend run build` | **Passed (`vite build` succeeded)** |

---

## Known Limitations & Open Deliverables

- **In-memory JWT storage (`D-12`):** Tokens are stored in React state only; reloading the browser tab clears the session and requires signing in again. Logout discards the client token without server-side token revocation (valid until 1-hour expiry).
- **Per-process rate limiting (`D-30`, `O-04`):** `express-rate-limit` uses in-memory stores scoped to a single Node process; multi-instance deployments would require a shared store.
- **Password byte cap (`D-08`):** Passwords exceeding 72 UTF-8 bytes are rejected rather than truncated to match `bcrypt`'s input limit.
- **Duplicate email response (`D-14`):** `POST /api/auth/register` returns `409 EMAIL_TAKEN` for existing addresses.
- **Pagination deferred (`D-48`, `O-03`):** `GET /api/events` and `GET /api/bookings/me` currently return full ordered result sets without pagination.
- **CORS / Proxy (`O-02`):** Vite proxies `/api` in development; production deployment assumes same-origin reverse proxying or an explicit CORS policy once origins are fixed.
- **E2E Browser Tests & Screenshots:** Playwright E2E browser tests (`D-01`) and live UI screenshots were not added/captured in this pass; frontend behavior is verified via React Testing Library (`jsdom`) and mocked `fetch` matching backend contracts, while backend routes are verified end-to-end against PostgreSQL via Supertest.
- **Pre-handover AI transcripts:** See [`prompts/README.md`](prompts/README.md) — this session's full redacted transcript (through the audit and submission-readiness updates) is included in [`prompts/`](prompts/), while earlier pre-handover Claude Code session exports (`5d68009`–`def3721`) were created in a prior environment and are not present in this repository.

---

## My AI Usage

AI coding assistants (Claude Code during initial project/spec scaffolding and Antigravity during `T-DB-01` recovery, Slice 1 completion, Slice 2 Events & Bookings, Frontend SPA, and documentation) were used as pair-programming tools under direct engineering supervision:

- **Architecture & Decisions:** Design constraints (`docs/architecture/decision-register.md` `D-01`–`D-50` and `docs/specs/slice-1-authentication.md`) were explicitly reviewed and approved before implementation—covering `BIGINT` paise monetary storage, conditional SQL inventory reservation, DB-fresh role checks, `jose` HS256 JWTs, and in-memory frontend token storage.
- **TDD Workflow:** Tests were written first (`RED`), verified to fail, implemented (`GREEN`), and checked against real PostgreSQL (`gatherly_test`). When integration testing surfaced real issues (such as the `npm` stdout banner breaking `20261212150000_create_users/migration.sql`, `DB-F09` hitting PostgreSQL `VARCHAR(100)` `22001` before `CHECK`, and Prisma `$queryRaw` wrapping SQLSTATE `23505` inside `P2010`), root causes were diagnosed from actual database/driver logs rather than mocked away.
- **Code Review & Verification:** Every AI-generated file, migration SQL, error mapping, and UI integration was reviewed for security (no secret logging, no `localStorage` tokens, strict unknown-field rejection) and verified by running unit, integration, concurrency, typecheck, and production build commands locally.
- **Transparency:** AI-assisted commits carry `Co-authored-by` trailers, and available session logs are preserved unedited (with local paths redacted) in [`prompts/`](prompts/).

The AI co-author trailers in the existing Git history use a placeholder email address (`AI@users.noreply.github.com`). GitHub resolves this address to an unrelated public account. This is an attribution-resolution issue only; the commits were authored and committed by me, and the trailers identify the AI tools used. No third-party contribution or repository access is implied.
