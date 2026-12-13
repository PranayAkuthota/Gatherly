import { Router, type RequestHandler } from 'express';
import { type PrismaClient } from '../../generated/prisma/client.js';
import {
  bookingAlreadyCancelledError,
  bookingNotFoundError,
  eventAlreadyStartedError,
  eventNotFoundError,
  insufficientSeatsError,
  serviceUnavailableError,
  validationError,
} from '../../lib/errors.js';
import { validateUuid } from '../../lib/validation.js';
import { requireJsonContentType } from '../../middleware/requireJson.js';
import { toBookingResponse, type BookingRecord } from './mapper.js';
import { validateCreateBookingBody } from './validation.js';

function requireDb(db: PrismaClient | undefined): PrismaClient {
  if (db === undefined) {
    throw serviceUnavailableError();
  }
  return db;
}

function parseBookingIdParam(rawId: unknown): string {
  const result = validateUuid(rawId, 'id');
  if (!result.ok) {
    throw validationError(result.errors);
  }
  return result.value;
}

interface ReservedEventRow {
  readonly id: string;
  readonly name: string;
  readonly venue: string;
  readonly startsAt: Date;
  readonly pricePaise: bigint;
}

/**
 * Bookings router (D-10, D-24, D-25, D-35 to D-39, D-47).
 * All routes require an authenticated user.
 */
export function createBookingsRouter(
  db: PrismaClient | undefined,
  auth: { readonly authenticate: RequestHandler },
): Router {
  const router = Router();

  router.use(auth.authenticate);

  router.get('/me', async (req, res) => {
    const client = requireDb(db);
    const userId = req.user!.id;

    const bookings = await client.booking.findMany({
      where: { userId },
      orderBy: [{ bookedAt: 'desc' }, { id: 'desc' }],
    });

    res.status(200).json({ bookings: bookings.map(toBookingResponse) });
  });

  router.get('/:id', async (req, res) => {
    const bookingId = parseBookingIdParam(req.params.id);
    const client = requireDb(db);
    const userId = req.user!.id;

    // Scope lookup to owner so another user's booking is never disclosed (D-38).
    const booking = await client.booking.findFirst({
      where: { id: bookingId, userId },
    });
    if (booking === null) {
      throw bookingNotFoundError();
    }

    res.status(200).json({ booking: toBookingResponse(booking) });
  });

  router.post('/', requireJsonContentType, async (req, res) => {
    const validated = validateCreateBookingBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    const client = requireDb(db);
    const userId = req.user!.id;
    const { eventId, quantity } = validated.value;

    const created = await client.$transaction(async (tx) => {
      // Single conditional UPDATE ... RETURNING using DB statement_timestamp() (D-37).
      const reserved = await tx.$queryRaw<ReservedEventRow[]>`
        UPDATE "events"
        SET "seats_available" = "seats_available" - ${quantity},
            "updated_at" = statement_timestamp()
        WHERE "id" = ${eventId}::uuid
          AND "starts_at" > statement_timestamp()
          AND "seats_available" >= ${quantity}
        RETURNING "id", "name", "venue", "starts_at" AS "startsAt", "price_paise" AS "pricePaise"
      `;

      const event = reserved[0];
      if (event === undefined) {
        const statusRows = await tx.$queryRaw<{ isPast: boolean }[]>`
          SELECT ("starts_at" <= statement_timestamp()) AS "isPast"
          FROM "events"
          WHERE "id" = ${eventId}::uuid
        `;
        const row = statusRows[0];
        if (row === undefined) {
          throw eventNotFoundError();
        }
        if (row.isPast) {
          throw eventAlreadyStartedError();
        }
        throw insufficientSeatsError();
      }

      const unitPricePaise = event.pricePaise;
      const totalPricePaise = unitPricePaise * BigInt(quantity);

      return tx.booking.create({
        data: {
          userId,
          eventId: event.id,
          quantity,
          unitPricePaise,
          totalPricePaise,
          eventName: event.name,
          eventVenue: event.venue,
          eventStartsAt: event.startsAt,
          status: 'CONFIRMED',
        },
      });
    });

    res.status(201).json({ booking: toBookingResponse(created) });
  });

  router.post('/:id/cancel', async (req, res) => {
    const bookingId = parseBookingIdParam(req.params.id);
    const client = requireDb(db);
    const userId = req.user!.id;

    const cancelled = await client.$transaction(async (tx) => {
      // Atomic CONFIRMED -> CANCELLED transition scoped to owner and future event start (D-38).
      const updatedRows = await tx.$queryRaw<BookingRecord[]>`
        UPDATE "bookings" b
        SET "status" = 'CANCELLED'::booking_status,
            "cancelled_at" = statement_timestamp()
        FROM "events" e
        WHERE b."id" = ${bookingId}::uuid
          AND b."user_id" = ${userId}::uuid
          AND b."event_id" = e."id"
          AND b."status" = 'CONFIRMED'::booking_status
          AND e."starts_at" > statement_timestamp()
        RETURNING b."id", b."user_id" AS "userId", b."event_id" AS "eventId",
                  b."quantity", b."unit_price_paise" AS "unitPricePaise",
                  b."total_price_paise" AS "totalPricePaise",
                  b."event_name" AS "eventName", b."event_venue" AS "eventVenue",
                  b."event_starts_at" AS "eventStartsAt", b."status"::text AS "status",
                  b."booked_at" AS "bookedAt", b."cancelled_at" AS "cancelledAt"
      `;

      const updated = updatedRows[0];
      if (updated === undefined) {
        const checkRows = await tx.$queryRaw<{ status: string; isPast: boolean }[]>`
          SELECT b."status"::text AS "status", (e."starts_at" <= statement_timestamp()) AS "isPast"
          FROM "bookings" b
          JOIN "events" e ON e."id" = b."event_id"
          WHERE b."id" = ${bookingId}::uuid
            AND b."user_id" = ${userId}::uuid
        `;
        const row = checkRows[0];
        if (row === undefined) {
          // Covers both nonexistent bookings and bookings owned by other users (D-38).
          throw bookingNotFoundError();
        }
        if (row.status === 'CANCELLED') {
          throw bookingAlreadyCancelledError();
        }
        throw eventAlreadyStartedError();
      }

      // Restore seats in the same transaction only after exactly one booking row transitioned (D-38).
      await tx.$executeRaw`
        UPDATE "events"
        SET "seats_available" = "seats_available" + ${updated.quantity},
            "updated_at" = statement_timestamp()
        WHERE "id" = ${updated.eventId}::uuid
      `;

      return updated;
    });

    res.status(200).json({ booking: toBookingResponse(cancelled) });
  });

  return router;
}
