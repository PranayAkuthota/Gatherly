# Gatherly Decision Register

Status: **FINAL** = approved by the engineer. Items are numbered D-xx. Open items are listed at the end; none block Slice 1.

Source key: **A** = assessment requirement, **I** = agreed interpretation, **R** = engineering recommendation adopted.

## 1. Platform and process

| ID | Decision | A | I | R | Status |
|---|---|---|---|---|---|
| D-01 | Stack: TypeScript, React + Vite + Tailwind, Node.js + Express 5, PostgreSQL + Prisma, Zod, Vitest, Supertest, React Testing Library, Playwright | Node/TS with Express allowed; persistent DB; React SPA | Approved list | Express 5 for native async error propagation | FINAL |
| D-02 | Fresh repository; first commit dated after receipt of the assessment; no code from Sweet Shop or Car Dealership katas | Fresh repo, dated after receipt | Verify before first commit | Record receipt date | FINAL |
| D-03 | AI transparency: co-author trailers on AI-assisted commits; "My AI Usage" in README; unedited history in `prompts/`, exported per session | Required | Follow exactly | Export after each session | FINAL |
| D-04 | Approved dependencies: `bcrypt`, `jose`, `express-rate-limit`, `helmet`. Node built-in env-file support in place of `dotenv`. No CORS or Pino now; CORS reassessed when deployment origins are known. | Not stated | No dependency without stated purpose | Keep dependency count minimal | FINAL |
| D-05 | Test tooling already installed: Vitest, Supertest, bcrypt (for hash verification in tests), TypeScript. Prisma, Express, Zod, jose, helmet and express-rate-limit are installed with the implementation slice. | Not stated | Install only what a test or implementation needs | Avoid installing unused packages | FINAL |

## 2. Authentication and identity

| ID | Decision | A | I | R | Status |
|---|---|---|---|---|---|
| D-06 | Public registration always creates `CUSTOMER`. Unknown top-level fields, including `role`, return 400. | Registration; admin-only endpoints | Yes | Reject rather than ignore unknown fields (mass-assignment defence) | FINAL |
| D-07 | Email: trimmed and lowercased before validation and storage. 1 to 254 characters after trimming. Exactly one `@`, no whitespace, non-empty local part, domain containing at least one dot. Stored in a unique normalised column with `CHECK (email = lower(email))` and `CHECK (email !~ '\s')`. | Users register and log in | Email is the login identifier | Database rejects whitespace inside the value; trimming remains an application responsibility | FINAL |
| D-08 | Password: bcrypt. Minimum 8 Unicode code points. Maximum 72 UTF-8 bytes, rejected never truncated. Stored exactly as typed (not trimmed). Whitespace-only rejected. No composition rules. | Not specified | Yes | bcrypt ignores bytes past 72; truncation would falsely reassure users | FINAL |
| D-09 | JWT via `jose`. HS256 only, verified against an explicit allow-list. One-hour expiry. Claims: `sub`, `role`, `iat`, `exp`. Secret of at least 32 bytes, checked at startup. | JWT authentication | Yes | Reject `alg: none` and other algorithms | FINAL |
| D-10 | Default-deny. Every `/api/events*` and `/api/bookings*` route requires a valid JWT, including list and search. Only `/api/auth/*` is public. | Events and Bookings are "Protected" | Yes | Auth middleware mounted on the whole protected router | FINAL |
| D-11 | Admin-protected routes re-read the user's current role from the database on every request. Token role is not trusted for authorisation. | Admin-only endpoints | Yes | Closes the stale-role window on demotion | FINAL |
| D-12 | Frontend holds the token in memory only. No `localStorage`, no refresh tokens. Logout discards the token. No server-side revocation; documented limitation. | Not specified | Yes | Avoids XSS-readable storage | FINAL |
| D-13 | Registration returns the user only. Login is a separate operation. | Register and login endpoints | Yes | Single-purpose endpoints | FINAL |
| D-14 | Duplicate email returns 409 `EMAIL_TAKEN`. Enumeration is an accepted, documented limitation. | Clear error for duplicates (events); not stated for users | Yes | Generic responses need email verification, out of scope | FINAL |
| D-15 | Registration requires `name`, `email` and `password`. | Users register | Yes | None | FINAL |
| D-16 | Login rate limit: 5 attempts per 15 minutes per client IP. Exceeding it returns 429 `RATE_LIMITED`. | Not stated | Approved by engineer | Brute-force protection | FINAL |
| D-17 | The login limiter counts all attempts, not only failed ones. | Not stated | Yes | Simpler, deterministic, does not depend on outcome | FINAL |
| D-18 | Registration: hash the password first, then insert. No duplicate-email pre-check query. Uniqueness enforced solely by the database unique constraint, mapped to 409 on the registration path. | Not stated | Yes | Removes check-then-insert race; reduces timing signal | FINAL |
| D-19 | Name: trimmed, 1 to 100 characters. | Not stated | Yes | Bounds stored data; matches DB column constraint | FINAL |
| D-20 | Registration limiter: 5 attempts per hour per client IP. Independent of the login limiter, with its own store and configuration. Returns 429 `RATE_LIMITED`. | Not stated | Approved by engineer | Registration runs bcrypt at cost 12 and enables enumeration; it needs throttling too | FINAL |
| D-21 | Both limiters are configurable independently and have independent stores and counters. | Not stated | Yes | Tests can configure each limiter without affecting the other | FINAL |

## 3. Errors, availability and serialisation

| ID | Decision | A | I | R | Status |
|---|---|---|---|---|---|
| D-22 | Error envelope: `{ "error": { "code", "message", "details"? } }`. Validation details name fields, never values. No stack traces, SQL or Prisma text in responses. | Clear errors | Yes | Prevents information leakage | FINAL |
| D-23 | Database connectivity failures return 503 `SERVICE_UNAVAILABLE`. Other unexpected failures return 500 `INTERNAL_ERROR`. Prisma error codes are mapped per operation; a global P2002 → "conflict" mapping is forbidden. | Robust error handling | Yes | Avoids misreporting other unique violations | FINAL |
| D-24 | Monetary values: PostgreSQL `BIGINT`, integer paise internally. Incoming event prices are bounded integers in paise. API JSON returns monetary values as decimal strings (e.g. `"49950"`). | Price preservation; no floating point | Yes | Avoids JSON number precision loss above 2^53 | FINAL |
| D-25 | Arbitrary database `BIGINT` values are never silently converted to JavaScript numbers. Monetary fields pass through explicit response mappers. | Not stated | Yes | Makes conversion an explicit decision | FINAL |
| D-26 | No seat cap introduced solely to make JSON number serialisation safe. Decimal strings make the cap unnecessary for correctness. | Not stated | Yes | Avoids an arbitrary product limit | FINAL |
| D-27 | `Cache-Control: no-store` on all API responses, not only authentication. | Not stated | Yes | Protects bookings and user data from intermediary caches | FINAL |
| D-28 | Security headers via `helmet` defaults, applied globally. | Not stated | Yes | Standard baseline | FINAL |

## 4. Rate limiting, proxies and logging

| ID | Decision | A | I | R | Status |
|---|---|---|---|---|---|
| D-29 | Client IP is resolved according to explicit trusted-proxy configuration. Default: trust no proxy. `X-Forwarded-For` is never trusted by default. | Not stated | Yes | Blind trust lets attackers spoof IPs and bypass limits | FINAL |
| D-30 | Limiter stores are scoped to the application instance. Limits and windows come from configuration. | Not stated | Yes | Test isolation; limitation documented | FINAL |
| D-31 | Logs never contain request bodies, `Authorization` headers, passwords, hashes or tokens. Error logs record error class and Prisma code only. | Not stated | Yes | Secret protection | FINAL |

## 5. Testing and configuration

| ID | Decision | A | I | R | Status |
|---|---|---|---|---|---|
| D-32 | Application built by a factory that accepts a configuration object. Only the entry point reads environment variables. | Clean code, SOLID | Yes | Injected configuration permits per-test limits and fresh stores | FINAL |
| D-33 | bcrypt cost 4 in test configuration; cost 12 in production. A separate unit test asserts the production default is 12. | Not stated | Yes | Keeps tests fast without leaving production cost unverified | FINAL |
| D-34 | Expiry tests sign tokens with past `exp` values. No sleeps, no fake timers. | Not stated | Yes | Deterministic | FINAL |
| D-35 | Eligibility tests use database-relative time (`now()`), not application-clock assumptions. | Not stated | Yes | Matches booking eligibility logic | FINAL |
| D-36 | Concurrency tests (registration, booking, cancellation) rely on database constraints and conditional updates, never on application pre-checks. | Not stated | Yes | Correctness under races | FINAL |

## 6. Booking, cancellation and events (approved; implemented in later slices)

| ID | Decision | Status |
|---|---|---|
| D-37 | Booking: a single conditional `UPDATE ... RETURNING ticket_price_paise` using `statement_timestamp()`, in a transaction that also inserts the booking. Any failure rolls back everything. | FINAL |
| D-38 | Cancellation: atomic `CONFIRMED → CANCELLED` transition. Seats restored only when exactly one row changes, in the same transaction. Non-owner receives 404. | FINAL |
| D-39 | Repeat bookings by the same user for the same event are allowed. | FINAL |
| D-40 | Upcoming means `starts_at > statement_timestamp()`. Sold-out events remain visible. Search covers upcoming events only. | FINAL |
| D-41 | Search: case-insensitive partial match on name and venue; exact category; inclusive date and price ranges; `%` and `_` escaped in user input. | FINAL |
| D-42 | Event codes unique case-insensitively via a normalised key column. | FINAL |
| D-43 | Start-time changes rejected when confirmed bookings exist. Updates moving an event into the past are rejected. Event creation with a past start is rejected. Non-time details remain editable after start. | FINAL |
| D-44 | Event deletion rejected when any booking exists, including cancelled ones. | FINAL |
| D-45 | Seats change only through booking, cancellation and add-seats. General updates cannot set seats. | FINAL |
| D-46 | Free events (price zero) permitted. Maximum ticket price ₹10,00,000 (100,000,000 paise), an explicit product constraint, not an assessment requirement. | FINAL |
| D-47 | No arbitrary per-booking ticket limit. Tickets must not exceed seats available. | FINAL |
| D-48 | Pagination desirable but lower priority than mandatory functionality. | FINAL (deferred) |
| D-49 | Timestamps require an explicit offset (ISO 8601). Stored as `TIMESTAMPTZ`, returned in UTC. | FINAL |
| D-50 | Event `pricePaise` in requests is a bounded integer. Responses return money as decimal strings (see D-24). | FINAL |

## 7. Open items

None block Slice 1.

| ID | Item | Blocks | Note |
|---|---|---|---|
| O-01 | Trusted proxy topology for deployment | Deployment only | Default of no trusted proxies applies until known |
| O-02 | CORS policy | Deployment only | Reassess when frontend and API origins are fixed |
| O-03 | Pagination design | S2 | Deferred per D-48 |
| O-04 | Rate-limiter store shared across instances | Multi-instance deployment | Per-process limitation documented |
