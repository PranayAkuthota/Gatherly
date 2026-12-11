# Prisma Client Generation: Mac Fallback Procedure

Used when the sandbox cannot reach `binaries.prisma.sh`. The generated client is produced by the official
Prisma CLI on a machine that can reach it, then transferred as a checksummed archive.

Pinned exactly: `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`. Do not upgrade or downgrade.

Generation opens no database connection. The placeholder `DATABASE_URL` below contains no secret.
Never include `.env.test`, credentials, or `node_modules` in the archive.

## Requirements

- Apple Silicon Mac (MacBook Air M1).
- Node.js 22 (`node -v` must start with `v22`).
- Xcode Command Line Tools, needed to build the `bcrypt` native module (`xcode-select --install` if `xcode-select -p` fails).
- Network access to `registry.npmjs.org` and `binaries.prisma.sh`.

## Steps

```sh
# 0. Tools
node -v                                   # must start with v22
xcode-select -p                           # must print a path

# 1. Clean checkout of the committed project
git clone <REPOSITORY_URL> gatherly-gen
cd gatherly-gen
git checkout master                       # the latest commit contains this document
git status --porcelain                    # must print nothing
git log -1 --oneline                      # record this hash

# 2. Install exactly the committed dependencies
npm ci

# 3. Confirm the pinned versions. Each line must print 7.10.1
node -p "['prisma','@prisma/client','@prisma/adapter-pg'].map(p=>p+'@'+require('./node_modules/'+p+'/package.json').version).join('\n')"

# 4. Generate with the official Prisma CLI, using a placeholder URL (no connection is made)
DATABASE_URL='postgresql://placeholder:placeholder@localhost:5432/gatherly_test' npx prisma generate 2>&1 | tee generate.log

# 5. Record the generator version inside the generated folder (written before the manifest)
npx prisma --version > src/generated/GENERATOR_VERSION.txt

# 6. Create the SHA-256 manifest. The file list is captured before the manifest is written, so the manifest never lists itself
cd src/generated
find . -type f | sort > /tmp/gatherly-files.txt
xargs shasum -a 256 < /tmp/gatherly-files.txt > MANIFEST.sha256
shasum -a 256 -c MANIFEST.sha256 | grep -vc ': OK$'     # must print 0
cd ../..

# 7. Archive only the generated folder. COPYFILE_DISABLE stops macOS adding ._ metadata files
COPYFILE_DISABLE=1 tar -czf ~/Desktop/gatherly-prisma-generated.tgz -C src generated
shasum -a 256 ~/Desktop/gatherly-prisma-generated.tgz      # record this value
tar -tzf ~/Desktop/gatherly-prisma-generated.tgz | grep -vc '^generated/'   # must print 0
tar -tzf ~/Desktop/gatherly-prisma-generated.tgz | grep -c '/\._'           # must print 0
```

## What to send

1. `gatherly-prisma-generated.tgz`
2. Its SHA-256 value (from step 7)
3. The commit hash (from step 1)
4. `generate.log` (contains no credentials)

Do not send `.env.test`, `node_modules`, or the whole repository.

## Verification in the sandbox before extraction

1. Compare the archive's SHA-256 with the value supplied. Stop on any difference.
2. List the archive. Every entry must be under `generated/`. Stop on absolute paths, `..` entries, or `._` files.
3. Extract into a temporary directory, not into the project.
4. Check every file against `MANIFEST.sha256`, and confirm the file list equals the manifest list.
5. Confirm `GENERATOR_VERSION.txt` reports Prisma 7.10.1.
6. Move the verified folder to `src/generated/`.
7. Verify the generated client imports, adapter initialisation, and a connection to `gatherly_test`.

`src/generated/` is gitignored and must never be committed.
