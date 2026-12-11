#!/usr/bin/env node
// Runs the Prisma CLI against the dedicated test database.
//
// Reads TEST_DATABASE_URL from .env.test, checks it, and passes it to the Prisma CLI as DATABASE_URL
// in the child process environment only. The URL is never printed. Error messages name the rule
// that failed, never the value.
//
// Usage: node scripts/prisma.mjs <prisma arguments>      e.g. node scripts/prisma.mjs generate

import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env.test');
const prismaCli = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
const KEY = 'TEST_DATABASE_URL=';

function fail(message) {
  console.error(`prisma-test: ${message}`);
  process.exit(1);
}

function readTestDatabaseUrl() {
  if (!existsSync(envFile)) fail('.env.test not found. Create it with a TEST_DATABASE_URL line (see README).');
  const line = readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith(KEY));
  if (!line) fail(`${KEY.slice(0, -1)} is missing from .env.test.`);
  return line.slice(KEY.length).trim();
}

// Mirrors the integration guard in tests/support/databaseGuard.ts. Keep the two in step.
function assertLocalTestUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('TEST_DATABASE_URL is not a valid URL.');
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) fail('TEST_DATABASE_URL must use the postgresql:// scheme.');
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) fail('TEST_DATABASE_URL host must be localhost, 127.0.0.1 or ::1.');
  if (url.search !== '' || url.hash !== '') fail('TEST_DATABASE_URL must not contain query parameters or a fragment.');
  if (!/^[^/]+_test$/.test(url.pathname.replace(/^\//, ''))) {
    fail('TEST_DATABASE_URL database name must be a single segment ending in "_test".');
  }
}

const prismaArgs = process.argv.slice(2);
if (prismaArgs.length === 0) fail('usage: node scripts/prisma.mjs <prisma arguments>');
if (!existsSync(prismaCli)) fail('Prisma CLI is not installed. Run npm install.');

const testDatabaseUrl = readTestDatabaseUrl();
assertLocalTestUrl(testDatabaseUrl);

const child = spawn(process.execPath, [prismaCli, ...prismaArgs], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: testDatabaseUrl },
});
child.on('exit', (code) => process.exit(code ?? 1));
