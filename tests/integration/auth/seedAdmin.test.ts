import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import bcrypt from 'bcrypt';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { seedAdmin, SeedAdminError } from '../../../src/modules/auth/seedAdmin.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

describe('Admin seed (Spec section 11)', () => {
  beforeAll(async () => {
    handle = await openTestDatabase();
  });

  afterAll(async () => {
    const opened = handle;
    handle = undefined;
    if (opened !== undefined) await opened.close();
  });

  beforeEach(async () => {
    await open().reset();
  });

  it('rejects missing or invalid admin env variables without writing to DB and without echoing secrets', async () => {
    const badPassword = 'short';
    await expect(
      seedAdmin(
        open().db,
        {
          ADMIN_EMAIL: 'admin@example.com',
          ADMIN_PASSWORD: badPassword,
          ADMIN_NAME: 'Admin User',
        },
        4,
      ),
    ).rejects.toBeInstanceOf(SeedAdminError);

    try {
      await seedAdmin(
        open().db,
        {
          ADMIN_EMAIL: 'admin@example.com',
          ADMIN_PASSWORD: badPassword,
          ADMIN_NAME: 'Admin User',
        },
        4,
      );
    } catch (err) {
      expect((err as Error).message).not.toContain(badPassword);
    }

    expect(await open().db.user.count()).toBe(0);
  });

  it('creates an ADMIN account when none exists, and is idempotent on repeat runs', async () => {
    const password = 'AdminStrongPassword9!';
    const first = await seedAdmin(
      open().db,
      {
        ADMIN_EMAIL: '  Admin@Example.COM ',
        ADMIN_PASSWORD: password,
        ADMIN_NAME: '  Platform Admin  ',
      },
      4,
    );

    expect(first.status).toBe('created');
    expect(first.email).toBe('admin@example.com');
    expect(first.message).toContain('admin@example.com');
    expect(first.message).not.toContain(password);

    const user = await open().db.user.findUnique({ where: { email: 'admin@example.com' } });
    expect(user).not.toBeNull();
    expect(user!.role).toBe('ADMIN');
    expect(user!.name).toBe('Platform Admin');
    expect(await bcrypt.compare(password, user!.passwordHash)).toBe(true);

    // Repeat run: idempotent, no change
    const second = await seedAdmin(
      open().db,
      {
        ADMIN_EMAIL: 'admin@example.com',
        ADMIN_PASSWORD: 'DifferentPassword9!',
        ADMIN_NAME: 'Platform Admin',
      },
      4,
    );

    expect(second.status).toBe('already_admin');
    expect(second.email).toBe('admin@example.com');
    expect(await open().db.user.count()).toBe(1);

    const afterRepeat = await open().db.user.findUnique({ where: { email: 'admin@example.com' } });
    expect(afterRepeat!.passwordHash).toBe(user!.passwordHash);
  });

  it('refuses to overwrite or auto-promote an existing CUSTOMER account and mentions manual promotion', async () => {
    const customer = await open().db.user.create({
      data: {
        name: 'Existing Customer',
        email: 'user@example.com',
        passwordHash: 'existing-hash-placeholder',
        role: 'CUSTOMER',
      },
    });

    await expect(
      seedAdmin(
        open().db,
        {
          ADMIN_EMAIL: 'user@example.com',
          ADMIN_PASSWORD: 'AdminStrongPassword9!',
          ADMIN_NAME: 'Admin User',
        },
        4,
      ),
    ).rejects.toThrow(/manual promotion/i);

    const unchanged = await open().db.user.findUnique({ where: { id: customer.id } });
    expect(unchanged!.role).toBe('CUSTOMER');
    expect(unchanged!.passwordHash).toBe('existing-hash-placeholder');
  });
});
