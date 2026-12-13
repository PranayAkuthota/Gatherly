import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '../../src/generated/prisma/client.js';

export interface TestActor {
  readonly id: string;
  readonly email: string;
  readonly token: string;
}

export async function createRegisteredUser(
  app: Express,
  db: PrismaClient,
  opts: {
    readonly name?: string;
    readonly email: string;
    readonly password?: string;
    readonly role?: 'CUSTOMER' | 'ADMIN';
  },
): Promise<TestActor> {
  const password = opts.password ?? 'Password123!';
  const reg = await request(app)
    .post('/api/auth/register')
    .send({
      name: opts.name ?? 'Test User',
      email: opts.email,
      password,
    });
  if (reg.status !== 201) {
    throw new Error(`Failed to register test user: ${reg.status}`);
  }
  const userId: string = reg.body.user.id;
  if (opts.role === 'ADMIN') {
    await db.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
  }
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: opts.email, password });
  if (login.status !== 200) {
    throw new Error(`Failed to login test user: ${login.status}`);
  }
  return {
    id: userId,
    email: opts.email.trim().toLowerCase(),
    token: login.body.token,
  };
}
