# T-DB-01 Mac Runbook

**Status: T-DB-01 is NOT complete.** It completes only when every gate below passes on the Mac.
Nothing in this document has been executed against a database.

## Rules

- Only `gatherly_test` is touched. The wrapper `scripts/prisma.mjs` refuses any database whose name does not end in `_test`.
- `migrate dev` is never used. It needs a shadow database, which needs CREATEDB, which the application role must not have.
- The three CHECK constraints are appended **once**, between Gate A and Gate C. Gate B refuses to append if they are already present.
- The shell runs with `noclobber` (Gate A0). A `>` redirect then refuses to overwrite an existing file, so nothing is replaced silently.
- A gate that fails means STOP. Do not continue, and do not edit a gate to make it pass.

## Verification status of the Prisma CLI syntax

| Item | Evidence available here | Status |
|---|---|---|
| `migrate diff --from-empty` | Flag name present in the installed 7.10.1 bundle; no removal wording found | **Mac must confirm** (Gate 0) |
| `migrate diff --to-schema` | Bundle states `--to-schema-datamodel` "was removed; use `--[from/to]-schema`" | Verified statically; **Mac must confirm** (Gate 0) |
| `migrate diff --script` | Declared as a Boolean option of `migrate diff` in the bundle | Verified statically; **Mac must confirm** (Gate 0) |
| `migrate deploy` | Command present in bundle | **Mac must confirm** (Gate 0) |
| `migrate status` | Command present in bundle | **Mac must confirm** (Gate 0) |
| `validate` | Command present in bundle | **Mac must confirm** (Gate 0) |
| `migration_lock.toml` | Read by the migration command; header text present in bundle | Verified statically |

The sandbox could not print the help output for these commands, because the CLI attempts the engine download first. Gate 0 is therefore the authoritative syntax check.

## Gate 0: CLI syntax (no database contact)

```sh
cd ~/Downloads/Gatherly
git status --porcelain            # shows only the files copied in for T-DB-01
git log -1 --oneline              # expected: def3721 ...
[ -d node_modules ] || npm ci
node -p "['prisma','@prisma/client','@prisma/adapter-pg'].map(p=>p+'@'+require('./node_modules/'+p+'/package.json').version).join('\n')"
```
Expected: three lines, each ending in `7.10.1`.

```sh
npm run db:test -- migrate diff --help
npm run db:test -- migrate deploy --help
npm run db:test -- migrate status --help
npm run db:test -- validate --help
```
**Gate 0 passes only if** the `migrate diff` help lists `--from-empty`, `--to-schema` and `--script`. If any flag is missing, STOP and report the help output.

## Gate 1: schema validation and client generation

```sh
npm run db:test -- validate
npm run db:generate:test
```
**Gate 1 passes only if** both commands exit 0.

## Gate A0: the migration directory must not already exist

```sh
set -o noclobber                  # from here on, `>` cannot overwrite an existing file
MIG=prisma/migrations/20261212150000_create_users
if [ -e "$MIG" ]; then
  echo "PRESENT: $MIG already exists. STOP."
  ls -la "$MIG"
else
  echo "absent: $MIG. Continue to Gate A."
fi
```

**Gate A0 passes only if** the output is `absent`.

If the output is `PRESENT`, STOP. Do not run Gate A. Read the existing files first:

```sh
cat "$MIG/migration.sql" 2>/dev/null || echo "no migration.sql in $MIG"
```

Continue only after you have decided, and recorded in your notes, that the existing directory is to be replaced. Then remove it by hand, with `rm -r "$MIG"`, and run Gate A0 again. The runbook never removes migration files for you.

## Gate A: generate the SQL and inspect ALL of it before anything is appended

```sh
mkdir -p "$MIG"
npm run db:test -- migrate diff --from-empty --to-schema prisma/schema.prisma --script > "$MIG/migration.sql"
cat "$MIG/migration.sql"          # read the whole file
```

The complete file must contain only:
- the enum type `user_role` with `CUSTOMER` and `ADMIN`;
- the table `users` with `id`, `name`, `email`, `password_hash`, `role` and `created_at`;
- the unique index on `email`.

Automated pre-checks:

```sh
grep -c 'CREATE TYPE "user_role"' "$MIG/migration.sql"     # must print 1
grep -c 'CREATE TABLE "users"' "$MIG/migration.sql"         # must print 1
grep -ciE 'DROP|DELETE|TRUNCATE' "$MIG/migration.sql"       # must print 0
grep -ci 'CHECK' "$MIG/migration.sql"                       # must print 0
```

**Gate A passes only if** every pre-check prints the expected value and the full read-through shows nothing outside the list above. If it fails, STOP. A failed Gate A means the schema or the generator is wrong, and it is not fixed by appending constraints.

## Gate B: append the three CHECK constraints, exactly once

```sh
grep -c 'users_email_lowercase_check\|users_email_no_whitespace_check\|users_name_length_check' "$MIG/migration.sql"
```
**Must print 0.** If it prints anything else, the constraints are already present and the file has been modified. STOP. Do not regenerate over it. Inspect the file, then follow the Gate A0 procedure: decide explicitly, remove the directory by hand with `rm -r "$MIG"`, run Gate A0, and then run Gate A again from the beginning.

```sh
cat >> "$MIG/migration.sql" << 'SQL'

ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase_check" CHECK ("email" = lower("email"));
ALTER TABLE "users" ADD CONSTRAINT "users_email_no_whitespace_check" CHECK ("email" !~ '\s');
ALTER TABLE "users" ADD CONSTRAINT "users_name_length_check" CHECK (char_length("name") BETWEEN 1 AND 100);
SQL
```

## Gate C: inspect the FINAL SQL again before it is applied

```sh
cat "$MIG/migration.sql"          # read the whole file again
for n in users_email_lowercase_check users_email_no_whitespace_check users_name_length_check; do
  echo "$n: $(grep -c "$n" "$MIG/migration.sql")"
done                              # each must print 1
grep -c 'ALTER TABLE "users" ADD CONSTRAINT' "$MIG/migration.sql"   # must print 3
```

**Gate C passes only if** each constraint name appears exactly once, there are exactly three `ADD CONSTRAINT` statements, and the complete file matches what Gate A approved plus those three lines.

## Gate D: migration lock file (written once)

```sh
if [ ! -f prisma/migrations/migration_lock.toml ]; then
cat > prisma/migrations/migration_lock.toml << 'TOML'
# Please do not edit this file manually
# It should be added in your version-control system (e.g., Git)
provider = "postgresql"
TOML
fi
cat prisma/migrations/migration_lock.toml
```

## Gate E: apply to gatherly_test

```sh
npm run db:test -- migrate status     # expected: one migration not yet applied
npm run db:test -- migrate deploy     # applies the migration to gatherly_test only
npm run db:test -- migrate status     # expected: database schema is up to date
```

**Gate E passes only if** `status` before deploy shows one pending migration, and `status` after deploy shows the schema up to date.

## Gate F: tests

```sh
npm run test:unit                                        # expected: 66 passed
npm run test:integration -- tests/integration/database   # expected: DB-F01 to DB-F14 all pass
```

If a foundation test fails, paste the test name and the printed failure, including any error text. The error text contains only test data (test email addresses and names). Do not edit the test to match the output.

## What to send back

1. Gate 0 output, especially the `migrate diff --help` flags.
2. Gate A and Gate C output, including the complete final `migration.sql`.
3. The Gate E `status` output before and after deploy.
4. The Gate F results, with failures in full.

## Verification that remains open on the Mac

- Exact CLI help output for every command in Gate 0.
- That `migrate diff` produces the expected `CREATE TYPE` and `CREATE TABLE` statements (Gate A).
- That the constraint-name assertions in DB-F07 to DB-F11 match the error text Prisma actually produces (Gate F).
- That the generated client resolves the `$queryRaw` types, which clears the implicit-`any` errors in `foundation.test.ts`.
- That `migrate deploy` applies the migration and records it in `_prisma_migrations` (Gate E).
- That DB-F04 passes with the migration applied, because it requires `_prisma_migrations` to contain rows.

The migration folder name `20261212150000_create_users` is a placeholder. It sets migration order only, and it can stay.
