#!/usr/bin/env node
// Production build script: generates Prisma Client first, then compiles TypeScript (tsconfig.build.json).
// Prisma Client generation makes no database connection; if DATABASE_URL is absent during an offline
// build, a non-connecting placeholder satisfies prisma.config.ts without reading .env.test.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
const tscCli = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

const generateEnv = {
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== ''
      ? process.env.DATABASE_URL
      : 'postgresql://placeholder:placeholder@localhost:5432/gatherly',
};

const gen = spawnSync(process.execPath, [prismaCli, 'generate'], {
  cwd: root,
  stdio: 'inherit',
  env: generateEnv,
});
if (gen.status !== 0) {
  process.exit(gen.status ?? 1);
}

const tsc = spawnSync(process.execPath, [tscCli, '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});
process.exit(tsc.status ?? 1);
