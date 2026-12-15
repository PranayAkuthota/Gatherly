import { Router, type RequestHandler } from 'express';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import {
  eventCodeTakenError,
  eventHasBookingsError,
  eventHasConfirmedBookingsError,
  eventNotFoundError,
  isForeignKeyConstraintViolation,
  isUniqueConstraintViolation,
  serviceUnavailableError,
  validationError,
} from '../../lib/errors.js';
import { validateUuid } from '../../lib/validation.js';
import { requireJsonContentType } from '../../middleware/requireJson.js';
import { toEventResponse, type EventRecord } from './mapper.js';
import {
  MAX_INT4,
  escapeLikePattern,
  validateAddSeatsBody,
  validateCreateEventBody,
  validateEventSearchQuery,
  validateUpdateEventBody,
} from './validation.js';

function requireDb(db: PrismaClient | undefined): PrismaClient {
  if (db === undefined) {
    throw serviceUnavailableError();
  }
  return db;
}

function parseIdParam(rawId: unknown): string {
  const result = validateUuid(rawId, 'id');
  if (!result.ok) {
    throw validationError(result.errors);
  }
  return result.value;
}

/**
 * Events router (D-10, D-11, D-40 to D-46, D-49, D-50).
 * Every route requires authentication; mutations require ADMIN role verified from PostgreSQL.
 */
export function createEventsRouter(
  db: PrismaClient | undefined,
  auth: { readonly authenticate: RequestHandler; readonly requireAdmin: RequestHandler },
): Router {
  const router = Router();

  router.use(auth.authenticate);

  router.get('/', async (req, res) => {
    const queryResult = validateEventSearchQuery(req.query as Record<string, unknown>);
    if (!queryResult.ok) {
      throw validationError(queryResult.errors);
    }

    const client = requireDb(db);
    const filters = queryResult.value;
    const conditions: Prisma.Sql[] = [Prisma.sql`"starts_at" > statement_timestamp()`];

    if (filters.q !== undefined) {
      const pattern = `%${escapeLikePattern(filters.q)}%`;
      conditions.push(
        Prisma.sql`("name" ILIKE ${pattern} ESCAPE '\\' OR "venue" ILIKE ${pattern} ESCAPE '\\')`,
      );
    }
    if (filters.category !== undefined) {
      conditions.push(Prisma.sql`"category" = ${filters.category}`);
    }
    if (filters.startsFrom !== undefined) {
      conditions.push(Prisma.sql`"starts_at" >= ${filters.startsFrom}`);
    }
    if (filters.startsTo !== undefined) {
      conditions.push(Prisma.sql`"starts_at" <= ${filters.startsTo}`);
    }
    if (filters.minPricePaise !== undefined) {
      conditions.push(Prisma.sql`"price_paise" >= ${filters.minPricePaise}`);
    }
    if (filters.maxPricePaise !== undefined) {
      conditions.push(Prisma.sql`"price_paise" <= ${filters.maxPricePaise}`);
    }

    const rows = await client.$queryRaw<EventRecord[]>(Prisma.sql`
      SELECT "id", "code", "name", "venue", "category", "description",
             "starts_at" AS "startsAt", "price_paise" AS "pricePaise",
             "seats_total" AS "seatsTotal", "seats_available" AS "seatsAvailable",
             "created_at" AS "createdAt", "updated_at" AS "updatedAt"
      FROM "events"
      WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY "starts_at" ASC, "id" ASC
    `);

    res.status(200).json({ events: rows.map(toEventResponse) });
  });

  router.get('/:id', async (req, res) => {
    const id = parseIdParam(req.params.id);
    const client = requireDb(db);

    const event = await client.event.findUnique({ where: { id } });
    if (event === null) {
      throw eventNotFoundError();
    }

    res.status(200).json({ event: toEventResponse(event) });
  });

  router.post('/', auth.requireAdmin, requireJsonContentType, async (req, res) => {
    const validated = validateCreateEventBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    const client = requireDb(db);
    const input = validated.value;

    try {
      const rows = await client.$queryRaw<EventRecord[]>(Prisma.sql`
        INSERT INTO "events" (
          "code", "code_key", "name", "venue", "category", "description",
          "starts_at", "price_paise", "seats_total", "seats_available"
        )
        SELECT
          ${input.code}, ${input.codeKey}, ${input.name}, ${input.venue}, ${input.category}, ${input.description},
          ${input.startsAt}, ${input.pricePaise}, ${input.seatsTotal}, ${input.seatsTotal}
        WHERE ${input.startsAt} > statement_timestamp()
        RETURNING "id", "code", "name", "venue", "category", "description",
                  "starts_at" AS "startsAt", "price_paise" AS "pricePaise",
                  "seats_total" AS "seatsTotal", "seats_available" AS "seatsAvailable",
                  "created_at" AS "createdAt", "updated_at" AS "updatedAt"
      `);

      const created = rows[0];
      if (created === undefined) {
        throw validationError([{ field: 'startsAt', message: 'Event start time must be in the future.' }]);
      }

      res.status(201).json({ event: toEventResponse(created) });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'code_key') || isUniqueConstraintViolation(err, 'events_code_key_key')) {
        throw eventCodeTakenError();
      }
      throw err;
    }
  });

  router.patch('/:id', auth.requireAdmin, requireJsonContentType, async (req, res) => {
    const id = parseIdParam(req.params.id);
    const validated = validateUpdateEventBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    const client = requireDb(db);
    const input = validated.value;

    try {
      const updated = await client.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "events" WHERE "id" = ${id}::uuid FOR UPDATE
        `;
        if (locked.length === 0) {
          throw eventNotFoundError();
        }

        if (input.startsAt !== undefined) {
          const timeCheck = await tx.$queryRaw<{ inFuture: boolean; hasConfirmed: boolean }[]>`
            SELECT
              (${input.startsAt} > statement_timestamp()) AS "inFuture",
              EXISTS(
                SELECT 1 FROM "bookings"
                WHERE "event_id" = ${id}::uuid AND "status" = 'CONFIRMED'
              ) AS "hasConfirmed"
          `;
          if (!timeCheck[0]?.inFuture) {
            throw validationError([{ field: 'startsAt', message: 'Event start time must be in the future.' }]);
          }
          if (timeCheck[0]?.hasConfirmed) {
            throw eventHasConfirmedBookingsError();
          }
        }

        const data: Prisma.EventUpdateInput = {};
        if (input.code !== undefined) data.code = input.code;
        if (input.codeKey !== undefined) data.codeKey = input.codeKey;
        if (input.name !== undefined) data.name = input.name;
        if (input.venue !== undefined) data.venue = input.venue;
        if (input.category !== undefined) data.category = input.category;
        if (input.description !== undefined) data.description = input.description;
        if (input.startsAt !== undefined) data.startsAt = input.startsAt;
        if (input.pricePaise !== undefined) data.pricePaise = input.pricePaise;

        return tx.event.update({
          where: { id },
          data,
        });
      });

      res.status(200).json({ event: toEventResponse(updated) });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'code_key') || isUniqueConstraintViolation(err, 'events_code_key_key')) {
        throw eventCodeTakenError();
      }
      throw err;
    }
  });

  router.post('/:id/seats', auth.requireAdmin, requireJsonContentType, async (req, res) => {
    const id = parseIdParam(req.params.id);
    const validated = validateAddSeatsBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    const client = requireDb(db);
    const { additionalSeats } = validated.value;
    const maxCurrentSeatsTotal = MAX_INT4 - additionalSeats;

    const updated = await client.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<EventRecord[]>`
        UPDATE "events"
        SET "seats_total" = "seats_total" + ${additionalSeats},
            "seats_available" = "seats_available" + ${additionalSeats},
            "updated_at" = statement_timestamp()
        WHERE "id" = ${id}::uuid
          AND "seats_total" <= ${maxCurrentSeatsTotal}
        RETURNING "id", "code", "name", "venue", "category", "description",
                  "starts_at" AS "startsAt", "price_paise" AS "pricePaise",
                  "seats_total" AS "seatsTotal", "seats_available" AS "seatsAvailable",
                  "created_at" AS "createdAt", "updated_at" AS "updatedAt"
      `;

      const updatedRow = rows[0];
      if (updatedRow !== undefined) {
        return updatedRow;
      }

      const existing = await tx.event.findUnique({
        where: { id },
        select: { id: true },
      });
      if (existing === null) {
        throw eventNotFoundError();
      }

      throw validationError([
        {
          field: 'additionalSeats',
          message: `additionalSeats would exceed the maximum supported total seats (${MAX_INT4}).`,
        },
      ]);
    });

    res.status(200).json({ event: toEventResponse(updated) });
  });

  router.delete('/:id', auth.requireAdmin, async (req, res) => {
    const id = parseIdParam(req.params.id);
    const client = requireDb(db);

    try {
      const deleted = await client.$queryRaw<{ id: string }[]>`
        DELETE FROM "events" WHERE "id" = ${id}::uuid RETURNING "id"
      `;
      if (deleted.length === 0) {
        throw eventNotFoundError();
      }
      res.status(204).end();
    } catch (err) {
      if (isForeignKeyConstraintViolation(err)) {
        throw eventHasBookingsError();
      }
      throw err;
    }
  });

  return router;
}
