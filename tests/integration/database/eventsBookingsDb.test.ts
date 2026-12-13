import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { openTestDatabase, captureRejection, errorText, type TestDatabase } from '../../support/database.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

describe('Events and Bookings database constraints', () => {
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

  it('enforces price_paise bounds (0..100000000) and seats_available bounds (0..seats_total)', async () => {
    const negPrice = await captureRejection(
      open().db.$executeRaw`INSERT INTO events (code, code_key, name, venue, category, starts_at, price_paise, seats_total, seats_available)
        VALUES ('E1', 'e1', 'Event', 'Hall', 'Music', now() + interval '1 day', -1, 10, 10)`,
    );
    expect(errorText(negPrice)).toContain('events_price_paise_range_check');

    const overMaxPrice = await captureRejection(
      open().db.$executeRaw`INSERT INTO events (code, code_key, name, venue, category, starts_at, price_paise, seats_total, seats_available)
        VALUES ('E2', 'e2', 'Event', 'Hall', 'Music', now() + interval '1 day', 100000001, 10, 10)`,
    );
    expect(errorText(overMaxPrice)).toContain('events_price_paise_range_check');

    const overSeats = await captureRejection(
      open().db.$executeRaw`INSERT INTO events (code, code_key, name, venue, category, starts_at, price_paise, seats_total, seats_available)
        VALUES ('E3', 'e3', 'Event', 'Hall', 'Music', now() + interval '1 day', 1000, 10, 11)`,
    );
    expect(errorText(overSeats)).toContain('events_seats_available_bounds_check');

    const negSeats = await captureRejection(
      open().db.$executeRaw`INSERT INTO events (code, code_key, name, venue, category, starts_at, price_paise, seats_total, seats_available)
        VALUES ('E4', 'e4', 'Event', 'Hall', 'Music', now() + interval '1 day', 1000, 10, -1)`,
    );
    expect(errorText(negSeats)).toContain('events_seats_available_bounds_check');
  });

  it('enforces booking total consistency, cancelled_at consistency, and ON DELETE RESTRICT', async () => {
    const user = await open().db.user.create({
      data: { name: 'User', email: 'user@example.com', passwordHash: 'hash' },
    });
    const event = await open().db.event.create({
      data: {
        code: 'E-1',
        codeKey: 'e-1',
        name: 'Concert',
        venue: 'Arena',
        category: 'Music',
        startsAt: new Date(Date.now() + 86_400_000),
        pricePaise: 50000n,
        seatsTotal: 10,
        seatsAvailable: 8,
      },
    });

    const badTotal = await captureRejection(
      open().db.$executeRaw`INSERT INTO bookings (user_id, event_id, quantity, unit_price_paise, total_price_paise, event_name, event_venue, event_starts_at)
        VALUES (${user.id}::uuid, ${event.id}::uuid, 2, 50000, 99999, 'Concert', 'Arena', ${event.startsAt})`,
    );
    expect(errorText(badTotal)).toContain('bookings_total_price_consistency_check');

    const badCancelled = await captureRejection(
      open().db.$executeRaw`INSERT INTO bookings (user_id, event_id, quantity, unit_price_paise, total_price_paise, event_name, event_venue, event_starts_at, status)
        VALUES (${user.id}::uuid, ${event.id}::uuid, 2, 50000, 100000, 'Concert', 'Arena', ${event.startsAt}, 'CANCELLED'::booking_status)`,
    );
    expect(errorText(badCancelled)).toContain('bookings_cancelled_at_consistency_check');

    // Valid cancelled booking still blocks event deletion (D-44)
    await open().db.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        quantity: 2,
        unitPricePaise: 50000n,
        totalPricePaise: 100000n,
        eventName: event.name,
        eventVenue: event.venue,
        eventStartsAt: event.startsAt,
        status: 'CANCELLED',
        cancelledAt: new Date(),
      },
    });

    const delErr = await captureRejection(
      open().db.event.delete({ where: { id: event.id } }),
    );
    expect(errorText(delErr)).toMatch(/foreign key constraint|23503|P2003/i);
  });
});
