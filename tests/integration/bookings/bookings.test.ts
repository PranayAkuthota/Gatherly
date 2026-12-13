import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { createAuthTestApp } from '../../support/authTestApp.js';
import { createRegisteredUser } from '../../support/authHelpers.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

function futureIso(hoursAhead: number): string {
  return new Date(Date.now() + hoursAhead * 3_600_000).toISOString();
}

describe('Bookings API (D-24, D-35 to D-39)', () => {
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

  it('requires authentication for all /api/bookings routes', async () => {
    const app = createAuthTestApp(open().db);

    expect((await request(app).post('/api/bookings').send({})).status).toBe(401);
    expect((await request(app).get('/api/bookings/me')).status).toBe(401);
    expect(
      (await request(app).post('/api/bookings/11111111-1111-1111-1111-111111111111/cancel')).status,
    ).toBe(401);
  });

  it('creates bookings with immutable snapshots, decimal string totals, repeat bookings, and GET /api/bookings/me', async () => {
    const app = createAuthTestApp(open().db);
    const admin = await createRegisteredUser(app, open().db, { email: 'admin@example.com', role: 'ADMIN' });
    const alice = await createRegisteredUser(app, open().db, { email: 'alice@example.com' });
    const bob = await createRegisteredUser(app, open().db, { email: 'bob@example.com' });

    const evtRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'BOOK-1',
        name: 'Jazz Night',
        venue: 'Club One',
        category: 'Music',
        startsAt: futureIso(48),
        pricePaise: 49950,
        seatsTotal: 10,
      });
    const eventId: string = evtRes.body.event.id;

    // First booking for Alice (quantity 2)
    const b1 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ eventId, quantity: 2 });

    expect(b1.status).toBe(201);
    expect(b1.body.booking).toMatchObject({
      userId: alice.id,
      eventId,
      quantity: 2,
      unitPricePaise: '49950',
      totalPricePaise: '99900',
      eventName: 'Jazz Night',
      eventVenue: 'Club One',
      status: 'CONFIRMED',
      cancelledAt: null,
    });

    // Repeat booking by the same user for the same event is allowed (D-39)
    const b2 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ eventId, quantity: 3 });
    expect(b2.status).toBe(201);

    // Bob books 1 ticket
    const b3 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ eventId, quantity: 1 });
    expect(b3.status).toBe(201);

    // Seats remaining: 10 - 2 - 3 - 1 = 4
    const updatedEvent = await open().db.event.findUnique({ where: { id: eventId } });
    expect(updatedEvent!.seatsAvailable).toBe(4);

    // Admin edits event name & price; existing booking snapshot must remain unchanged
    await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Jazz Night Renamed', pricePaise: 99900 });

    const aliceBookings = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceBookings.status).toBe(200);
    expect(aliceBookings.body.bookings).toHaveLength(2);
    for (const bk of aliceBookings.body.bookings) {
      expect(bk.userId).toBe(alice.id);
      expect(bk.eventName).toBe('Jazz Night');
      expect(bk.unitPricePaise).toBe('49950');
    }
  });

  it('rejects invalid quantities, past events, and insufficient inventory', async () => {
    const app = createAuthTestApp(open().db);
    const customer = await createRegisteredUser(app, open().db, { email: 'cust@example.com' });

    const pastEvent = await open().db.event.create({
      data: {
        code: 'PAST-BK',
        codeKey: 'past-bk',
        name: 'Past Show',
        venue: 'Hall',
        category: 'Music',
        startsAt: new Date(Date.now() - 3_600_000),
        pricePaise: 1000n,
        seatsTotal: 10,
        seatsAvailable: 10,
      },
    });

    const futureEvent = await open().db.event.create({
      data: {
        code: 'SMALL-BK',
        codeKey: 'small-bk',
        name: 'Small Show',
        venue: 'Hall',
        category: 'Music',
        startsAt: new Date(Date.now() + 24 * 3_600_000),
        pricePaise: 1000n,
        seatsTotal: 3,
        seatsAvailable: 2,
      },
    });

    const badQty = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ eventId: futureEvent.id, quantity: 0 });
    expect(badQty.status).toBe(400);

    const pastRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ eventId: pastEvent.id, quantity: 1 });
    expect(pastRes.status).toBe(409);
    expect(pastRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

    const overRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ eventId: futureEvent.id, quantity: 3 });
    expect(overRes.status).toBe(409);
    expect(overRes.body.error.code).toBe('INSUFFICIENT_SEATS');
    expect((await open().db.event.findUnique({ where: { id: futureEvent.id } }))!.seatsAvailable).toBe(2);
  });

  it('prevents overselling under concurrent booking requests (D-36, D-37)', async () => {
    const app = createAuthTestApp(open().db);
    const users = await Promise.all([
      createRegisteredUser(app, open().db, { email: 'u1@example.com' }),
      createRegisteredUser(app, open().db, { email: 'u2@example.com' }),
      createRegisteredUser(app, open().db, { email: 'u3@example.com' }),
      createRegisteredUser(app, open().db, { email: 'u4@example.com' }),
      createRegisteredUser(app, open().db, { email: 'u5@example.com' }),
    ]);

    const hotEvent = await open().db.event.create({
      data: {
        code: 'HOT-1',
        codeKey: 'hot-1',
        name: 'Hot Concert',
        venue: 'Studio',
        category: 'Music',
        startsAt: new Date(Date.now() + 24 * 3_600_000),
        pricePaise: 25000n,
        seatsTotal: 5,
        seatsAvailable: 5,
      },
    });

    // 5 concurrent requests of quantity 2 against 5 seats -> at most 2 succeed (4 seats), 3 fail with 409
    const responses = await Promise.all(
      users.map((u) =>
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${u.token}`)
          .send({ eventId: hotEvent.id, quantity: 2 }),
      ),
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(2);
    expect(conflicts).toHaveLength(3);
    for (const c of conflicts) {
      expect(c.body.error.code).toBe('INSUFFICIENT_SEATS');
    }

    const after = await open().db.event.findUnique({ where: { id: hotEvent.id } });
    expect(after!.seatsAvailable).toBe(1);
    expect(await open().db.booking.count({ where: { eventId: hotEvent.id } })).toBe(2);
  });

  it('cancels owner booking before start, restores seats once even under concurrency, hides non-owner bookings as 404, and blocks post-start cancellation', async () => {
    const app = createAuthTestApp(open().db);
    const owner = await createRegisteredUser(app, open().db, { email: 'owner@example.com' });
    const other = await createRegisteredUser(app, open().db, { email: 'other@example.com' });

    const evt = await open().db.event.create({
      data: {
        code: 'CANCEL-1',
        codeKey: 'cancel-1',
        name: 'Theater',
        venue: 'Main Stage',
        category: 'Arts',
        startsAt: new Date(Date.now() + 24 * 3_600_000),
        pricePaise: 30000n,
        seatsTotal: 10,
        seatsAvailable: 10,
      },
    });

    const book = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ eventId: evt.id, quantity: 4 });
    expect(book.status).toBe(201);
    const bookingId: string = book.body.booking.id;

    // Non-owner must get 404 (not 403) so another user's booking is never revealed (D-38)
    const nonOwnerGet = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${other.token}`);
    expect(nonOwnerGet.status).toBe(404);
    expect(nonOwnerGet.body.error.code).toBe('BOOKING_NOT_FOUND');

    const nonOwnerCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${other.token}`);
    expect(nonOwnerCancel.status).toBe(404);
    expect(nonOwnerCancel.body.error.code).toBe('BOOKING_NOT_FOUND');

    const missingCancel = await request(app)
      .post('/api/bookings/11111111-1111-1111-1111-111111111111/cancel')
      .set('Authorization', `Bearer ${other.token}`);
    expect(nonOwnerCancel.body).toEqual(missingCancel.body);

    // Concurrent cancellation attempts: exactly 1 succeeds, 1 returns 409, seats restored exactly once!
    const [c1, c2] = await Promise.all([
      request(app).post(`/api/bookings/${bookingId}/cancel`).set('Authorization', `Bearer ${owner.token}`),
      request(app).post(`/api/bookings/${bookingId}/cancel`).set('Authorization', `Bearer ${owner.token}`),
    ]);

    const cancelStatuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(cancelStatuses).toEqual([200, 409]);

    const afterCancelEvent = await open().db.event.findUnique({ where: { id: evt.id } });
    expect(afterCancelEvent!.seatsAvailable).toBe(10);

    const storedBooking = await open().db.booking.findUnique({ where: { id: bookingId } });
    expect(storedBooking!.status).toBe('CANCELLED');
    expect(storedBooking!.cancelledAt).not.toBeNull();

    // Post-start cancellation must be rejected
    const startedEvent = await open().db.event.create({
      data: {
        code: 'STARTED-BK',
        codeKey: 'started-bk',
        name: 'Started',
        venue: 'Hall',
        category: 'Arts',
        startsAt: new Date(Date.now() - 60_000),
        pricePaise: 10000n,
        seatsTotal: 5,
        seatsAvailable: 3,
      },
    });
    const pastBooking = await open().db.booking.create({
      data: {
        userId: owner.id,
        eventId: startedEvent.id,
        quantity: 2,
        unitPricePaise: 10000n,
        totalPricePaise: 20000n,
        eventName: startedEvent.name,
        eventVenue: startedEvent.venue,
        eventStartsAt: startedEvent.startsAt,
        status: 'CONFIRMED',
      },
    });

    const lateCancel = await request(app)
      .post(`/api/bookings/${pastBooking.id}/cancel`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(lateCancel.status).toBe(409);
    expect(lateCancel.body.error.code).toBe('EVENT_ALREADY_STARTED');
    expect((await open().db.event.findUnique({ where: { id: startedEvent.id } }))!.seatsAvailable).toBe(3);
  });
});
