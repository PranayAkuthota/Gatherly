import { defineConfig, env } from 'prisma/config';

// Prisma 7 reads the connection URL from this file, not from schema.prisma.
// Prisma ORM 7 does not load .env files itself; the scripts load .env.test through Node's --env-file support.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: env('DATABASE_URL'),
  },
});
