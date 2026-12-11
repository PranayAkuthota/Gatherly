# Slice 1 Specification: Authentication and Registration

Status: FINAL, approved by engineer. Decision references (D-xx) point to `docs/architecture/decision-register.md`.

## 1. Scope

In scope: registration, login, authentication and role middleware, the admin seed script, the `users` table, and the logging, error and header rules that apply to them.

Out of scope: events, bookings, the frontend, and any production admin route. The role guard is tested on a route defined only inside the test application.

## 2. Endpoints

### 2.1 `POST /api/auth/register`

Request body: `{ "name": string, "email": string, "password": string }`

| Status | Code | Condition | Response body |
|---|---|---|---|
| 201 | n/a | Account created | `{ "user": { "id", "email", "name", "role", "createdAt" } }` |
| 400 | `VALIDATION_ERROR` | Any field rule fails | Envelope with `details` naming fields |
| 400 | `MALFORMED_JSON` | Body cannot be parsed | Envelope |
| 409 | `EMAIL_TAKEN` | Normalised email already exists | Envelope |
| 413 | `PAYLOAD_TOO_LARGE` | Body exceeds 10 KB | Envelope |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Content type is not JSON | Envelope |
| 429 | `RATE_LIMITED` | Registration limiter exceeded (D-20) | Envelope, `Retry-After` header |
| 503 | `SERVICE_UNAVAILABLE` | Database unreachable | Envelope |
| 500 | `INTERNAL_ERROR` | Any other failure | Envelope, no detail |

`role` in the response is always `"CUSTOMER"`. `createdAt` is ISO 8601 UTC.

### 2.2 `POST /api/auth/login`

Request body: `{ "email": string, "password": string }`

| Status | Code | Condition | Response body |
|---|---|---|---|
| 200 | n/a | Credentials valid | `{ "token": string, "expiresAt": string }` (ISO 8601 UTC) |
| 400 | `VALIDATION_ERROR` | Missing or wrong-typed fields, or malformed email | Envelope |
| 400 | `MALFORMED_JSON` | Body cannot be parsed | Envelope |
| 401 | `INVALID_CREDENTIALS` | Wrong password or unknown email. Identical body in both cases. | Envelope |
| 429 | `RATE_LIMITED` | Login limiter exceeded (D-16) | Envelope, `Retry-After` header |
| 503 | `SERVICE_UNAVAILABLE` | Database unreachable | Envelope |
| 500 | `INTERNAL_ERROR` | Any other failure | Envelope |

Login does not apply password composition or length policy. Any non-empty string that is a valid string type is compared against the stored hash. Password policy applies at registration only.

Login `email` is normalised with the same rule as registration, so `ALICE@example.com` matches `alice@example.com`.

## 3. Field rules

| Field | Rule |
|---|---|
| `name` | Required string. Trimmed. 1 to 100 characters after trimming (D-19). |
| `email` | Required string. Trimmed and lowercased. 1 to 254 characters. Exactly one `@`. No whitespace. Non-empty local part. Domain contains at least one dot (D-07). |
| `password` | Required string. Not trimmed; stored exactly as provided. At least 8 Unicode code points. At most 72 UTF-8 bytes; longer values are rejected, never truncated. Not whitespace-only (D-08). |
| All fields | Non-string values are rejected without coercion. Unknown top-level fields are rejected (D-06). |

### 3.1 Error detail format

`details` is an array of `{ "field": string, "message": string }`. Messages describe the rule and never echo the submitted value. The password is never present in any error output.

## 4. Password hashing

- Algorithm: bcrypt.
- Cost: 12 in production; 4 in test configuration (D-33). The application reads the cost from injected configuration.
- The hash is computed before the insert (D-18). A duplicate email therefore costs a hash too, which reduces the timing difference between new and existing accounts.
- The stored value is the bcrypt hash only. The plaintext is never persisted or logged.

## 5. Registration sequence

1. Parse JSON, enforcing content type and size limits.
2. Rate-limit check on registration limiter (D-20). Counting occurs before validation, so invalid submissions consume the budget.
3. Validate fields. Normalise email, trim name.
4. Hash password.
5. Insert user with `role = CUSTOMER`. Database assigns `id` and `created_at`.
6. On unique-constraint violation for `email`: return 409 `EMAIL_TAKEN`. No pre-check query exists.
7. Return 201 with the user object (D-13).

## 6. Token

- Library: `jose`. Algorithm: HS256 only, verified against an explicit allow-list (D-09).
- Claims: `sub` (user ID), `role`, `iat`, `exp`. No email, name or hash.
- Expiry: one hour after issue.
- Secret: at least 32 bytes. Application refuses to start otherwise.
- Verification rejects `alg: none`, other algorithms, bad signatures, expired tokens and missing required claims with the same generic 401.

## 7. Authentication middleware

Ordered steps:

1. No `Authorization` header, or scheme is not `Bearer` (case-insensitive): 401 `UNAUTHENTICATED`.
2. Verify token per section 6. Any failure: 401 `UNAUTHENTICATED`, generic message. The response does not reveal whether the token was expired or tampered.
3. Load the user by `sub`. Not found: 401 `UNAUTHENTICATED`.
4. For admin-protected routes, use the database role, not the token role (D-11). Not `ADMIN`: 403 `FORBIDDEN`.
5. Attach `req.user = { id, role }` using database values.

Database connectivity failure during steps 3 or 4 returns 503, not 401.

## 8. Rate limiting (D-16, D-20, D-21, D-29, D-30)

| Limiter | Limit | Window | Counts | Keyed by |
|---|---|---|---|---|
| Login | 5 | 15 minutes | Every attempt | Client IP |
| Registration | 5 | 1 hour | Every attempt | Client IP |

- Each limiter has its own store and counter.
- Limits and windows are configurable through injected configuration. The entry point maps environment variables to that configuration.
- Client IP is resolved through explicit trusted-proxy configuration. Default: no trusted proxies, so the socket address is used (D-29). `X-Forwarded-For` is never trusted unless explicitly configured.
- Exceeding a limit returns 429 with `Retry-After` in seconds.
- Stores are per application instance and reset on restart (D-30).

## 9. Headers

Every API response, not only authentication responses (D-27):

- `Content-Type: application/json`
- `Cache-Control: no-store`

`helmet` defaults apply globally (D-28).

## 10. Logging (D-31)

- Request logs: method, route template, status code, duration, request ID.
- Never logged: request bodies, `Authorization` headers, passwords, hashes, tokens.
- Error logs: error class and Prisma error code where present. Never the request payload.

## 11. Admin seed script

Environment variables: `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`. Validated by the same rules as registration.

| Case | Behaviour | Exit code |
|---|---|---|
| Variable missing or invalid | No database write | Non-zero |
| No account with this email | Create `ADMIN` account with bcrypt hash | 0 |
| Account exists as `ADMIN` | No change | 0 |
| Account exists as `CUSTOMER` | No change. Message states manual promotion is required. | Non-zero |

- Output reports the outcome and the email only. Never the password or hash.
- The script is never run by application startup.
- Password rotation is a documented manual operation, not part of the script.

## 12. Database: `users` table

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | Primary key, default `gen_random_uuid()` |
| `email` | `VARCHAR(254)` | Not null, unique, `CHECK (email = lower(email))`, `CHECK (email !~ '\s')` |
| `name` | `VARCHAR(100)` | Not null, `CHECK (char_length(name) BETWEEN 1 AND 100)` |
| `password_hash` | `TEXT` | Not null |
| `role` | enum `user_role` (`CUSTOMER`, `ADMIN`) | Not null, default `CUSTOMER` |
| `created_at` | `TIMESTAMPTZ` | Not null, default `now()` |

The database does not trim. Trimming is an application responsibility; the database rejects whitespace inside the email so the two agree on what is storable.

## 13. Error handling mapping (D-23)

| Condition | Status | Code |
|---|---|---|
| Prisma unique violation on `users.email`, registration path only | 409 | `EMAIL_TAKEN` |
| Prisma connectivity error (cannot reach database) | 503 | `SERVICE_UNAVAILABLE` |
| Any other error | 500 | `INTERNAL_ERROR` |

A unique violation on any other operation is not mapped to a registration response.

## 14. Known limitations (for README)

- Duplicate-email responses reveal whether an address is registered (D-14).
- Logout does not revoke tokens. A stolen token is valid until it expires, at most one hour.
- Rate-limit state is per process and resets on restart (D-30).
- Passwords are limited to 72 bytes by bcrypt. Longer passwords are rejected rather than silently truncated.

## 15. Test mapping

| Test group | Verifies |
|---|---|
| T-UNIT-01 (email and password validation) | Sections 3, 3.1 |
| T-INT-01 (successful registration and hashing) | Sections 2.1, 4, 5 (success path), 9, 12 (defaults) |
| T-INT-02 onward (planned) | Duplicate handling, concurrency, validation over HTTP, login, middleware, role freshness, rate limits, seed script, logging, database constraints |
