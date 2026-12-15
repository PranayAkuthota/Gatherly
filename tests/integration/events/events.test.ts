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

function pastIso(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
}

describe('Events API (D-10, D-11, D-24, D-40 to D-46, D-49, D-50)', () => {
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

  it('requires authentication for all /api/events routes and ADMIN role for mutations', async () => {
    const app = createAuthTestApp(open().db);
    const customer = await createRegisteredUser(app, open().db, { email: 'cust@example.com' });

    const unauthList = await request(app).get('/api/events');
    expect(unauthList.status).toBe(401);

    const unauthCreate = await request(app).post('/api/events').send({});
    expect(unauthCreate.status).toBe(401);

    const custCreate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({
        code: 'EVT-1',
        name: 'Show',
        venue: 'Hall',
        category: 'Music',
        startsAt: futureIso(24),
        pricePaise: 1000,
        seatsTotal: 10,
      });
    expect(custCreate.status).toBe(403);
    expect(custCreate.body.error.code).toBe('FORBIDDEN');
  });

  it('creates events (including free events), enforces case-insensitive unique code, and rejects past startsAt', async () => {
    const app = createAuthTestApp(open().db);
    const admin = await createRegisteredUser(app, open().db, {
      email: 'admin@example.com',
      role: 'ADMIN',
    });

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'Music-2026',
        name: 'Indie Night',
        venue: 'Blue Note',
        category: 'Music',
        startsAt: futureIso(48),
        pricePaise: 49950,
        seatsTotal: 100,
      });

    expect(created.status).toBe(201);
    expect(created.body.event).toMatchObject({
      code: 'Music-2026',
      name: 'Indie Night',
      pricePaise: '49950',
      seatsTotal: 100,
      seatsAvailable: 100,
    });

    const freeEvent = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'FREE-MEET',
        name: 'Community Meetup',
        venue: 'Hub',
        category: 'Tech',
        startsAt: futureIso(24),
        pricePaise: 0,
        seatsTotal: 50,
      });
    expect(freeEvent.status).toBe(201);
    expect(freeEvent.body.event.pricePaise).toBe('0');

    const dupCode = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'music-2026',
        name: 'Duplicate',
        venue: 'Elsewhere',
        category: 'Music',
        startsAt: futureIso(72),
        pricePaise: 1000,
        seatsTotal: 10,
      });
    expect(dupCode.status).toBe(409);
    expect(dupCode.body.error.code).toBe('EVENT_CODE_TAKEN');

    const pastCreate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'PAST-1',
        name: 'Past Event',
        venue: 'Hall',
        category: 'Tech',
        startsAt: pastIso(2),
        pricePaise: 1000,
        seatsTotal: 10,
      });
    expect(pastCreate.status).toBe(400);
    expect(pastCreate.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lists upcoming events (including sold-out) and supports search, exact category, date/price ranges, and LIKE escaping', async () => {
    const app = createAuthTestApp(open().db);
    const customer = await createRegisteredUser(app, open().db, { email: 'cust@example.com' });

    const t1 = new Date(Date.now() + 10 * 3_600_000);
    const t2 = new Date(Date.now() + 20 * 3_600_000);
    const t3 = new Date(Date.now() + 30 * 3_600_000);
    const past = new Date(Date.now() - 5 * 3_600_000);

    await open().db.event.createMany({
      data: [
        {
          code: 'PAST',
          codeKey: 'past',
          name: 'Past 100% Rock',
          venue: 'Old Hall',
          category: 'Music',
          startsAt: past,
          pricePaise: 1000n,
          seatsTotal: 10,
          seatsAvailable: 10,
        },
        {
          code: 'SOLD',
          codeKey: 'sold',
          name: '100% Acoustic_Night',
          venue: 'Stage A',
          category: 'Music',
          startsAt: t1,
          pricePaise: 5000n,
          seatsTotal: 10,
          seatsAvailable: 0,
        },
        {
          code: 'PLAIN',
          codeKey: 'plain',
          name: '1000 AcousticXNight',
          venue: 'Stage B',
          category: 'Music',
          startsAt: t2,
          pricePaise: 15000n,
          seatsTotal: 20,
          seatsAvailable: 20,
        },
        {
          code: 'TECH',
          codeKey: 'tech',
          name: 'TypeScript Conf',
          venue: '100% Tech_Venue',
          category: 'Technology',
          startsAt: t3,
          pricePaise: 25000n,
          seatsTotal: 100,
          seatsAvailable: 80,
        },
      ],
    });

    const allUpcoming = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${customer.token}`);
    expect(allUpcoming.status).toBe(200);
    expect(allUpcoming.body.events.map((e: { code: string }) => e.code)).toEqual(['SOLD', 'PLAIN', 'TECH']);

    // Literal % and _ escaping in q (must NOT match '1000' or 'AcousticXNight')
    const escapedPct = await request(app)
      .get('/api/events')
      .query({ q: '100%' })
      .set('Authorization', `Bearer ${customer.token}`);
    expect(escapedPct.status).toBe(200);
    expect(escapedPct.body.events.map((e: { code: string }) => e.code)).toEqual(['SOLD', 'TECH']);

    const escapedUnderscore = await request(app)
      .get('/api/events')
      .query({ q: 'Acoustic_Night' })
      .set('Authorization', `Bearer ${customer.token}`);
    expect(escapedUnderscore.status).toBe(200);
    expect(escapedUnderscore.body.events.map((e: { code: string }) => e.code)).toEqual(['SOLD']);

    // Exact category + price range
    const filtered = await request(app)
      .get('/api/events')
      .query({
        category: 'Music',
        minPricePaise: '5000',
        maxPricePaise: '15000',
        startsFrom: t1.toISOString(),
        startsTo: t2.toISOString(),
      })
      .set('Authorization', `Bearer ${customer.token}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.events.map((e: { code: string }) => e.code)).toEqual(['SOLD', 'PLAIN']);
  });

  it('enforces update rules (no seats in PATCH, no past start, no start-time change with confirmed bookings, editable non-time after start)', async () => {
    const app = createAuthTestApp(open().db);
    const admin = await createRegisteredUser(app, open().db, { email: 'admin@example.com', role: 'ADMIN' });
    const customer = await createRegisteredUser(app, open().db, { email: 'cust@example.com' });

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'CONF-1',
        name: 'Conf One',
        venue: 'Hall A',
        category: 'Tech',
        startsAt: futureIso(48),
        pricePaise: 10000,
        seatsTotal: 50,
      });
    const eventId: string = created.body.event.id;

    // Rejects setting seats in PATCH (D-45)
    const rejectSeats = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ seatsTotal: 999 });
    expect(rejectSeats.status).toBe(400);

    // Rejects moving start time into the past (D-43)
    const rejectPast = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ startsAt: pastIso(1) });
    expect(rejectPast.status).toBe(400);

    // Add a confirmed booking directly, then verify start time cannot change while name can
    await open().db.booking.create({
      data: {
        userId: customer.id,
        eventId,
        quantity: 1,
        unitPricePaise: 10000n,
        totalPricePaise: 10000n,
        eventName: 'Conf One',
        eventVenue: 'Hall A',
        eventStartsAt: new Date(created.body.event.startsAt),
        status: 'CONFIRMED',
      },
    });

    const lockStart = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ startsAt: futureIso(72) });
    expect(lockStart.status).toBe(409);
    expect(lockStart.body.error.code).toBe('EVENT_HAS_CONFIRMED_BOOKINGS');

    const editName = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Conf One Renamed' });
    expect(editName.status).toBe(200);
    expect(editName.body.event.name).toBe('Conf One Renamed');

    // Non-time details remain editable after event start (D-43)
    const pastEvent = await open().db.event.create({
      data: {
        code: 'STARTED',
        codeKey: 'started',
        name: 'Already Started',
        venue: 'Old Venue',
        category: 'Tech',
        startsAt: new Date(Date.now() - 3_600_000),
        pricePaise: 5000n,
        seatsTotal: 20,
        seatsAvailable: 20,
      },
    });
    const postStartEdit = await request(app)
      .patch(`/api/events/${pastEvent.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ venue: 'Updated Venue' });
    expect(postStartEdit.status).toBe(200);
    expect(postStartEdit.body.event.venue).toBe('Updated Venue');
  });

  it('adds seats atomically and rejects event deletion when any booking (even cancelled) exists', async () => {
    const app = createAuthTestApp(open().db);
    const admin = await createRegisteredUser(app, open().db, { email: 'admin@example.com', role: 'ADMIN' });
    const customer = await createRegisteredUser(app, open().db, { email: 'cust@example.com' });

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'SEAT-1',
        name: 'Seat Event',
        venue: 'Hall',
        category: 'Music',
        startsAt: futureIso(48),
        pricePaise: 2000,
        seatsTotal: 10,
      });
    const eventId: string = created.body.event.id;

    const added = await request(app)
      .post(`/api/events/${eventId}/seats`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: 15 });
    expect(added.status).toBe(200);
    expect(added.body.event.seatsTotal).toBe(25);
    expect(added.body.event.seatsAvailable).toBe(25);

    // Event with no bookings can be deleted
    const deletable = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'DEL-OK',
        name: 'Deletable',
        venue: 'Hall',
        category: 'Music',
        startsAt: futureIso(48),
        pricePaise: 2000,
        seatsTotal: 10,
      });
    const delOk = await request(app)
      .delete(`/api/events/${deletable.body.event.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delOk.status).toBe(204);

    // Cancelled booking still blocks deletion (D-44)
    await open().db.booking.create({
      data: {
        userId: customer.id,
        eventId,
        quantity: 2,
        unitPricePaise: 2000n,
        totalPricePaise: 4000n,
        eventName: 'Seat Event',
        eventVenue: 'Hall',
        eventStartsAt: new Date(created.body.event.startsAt),
        status: 'CANCELLED',
        cancelledAt: new Date(),
      },
    });

    const delBlocked = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delBlocked.status).toBe(409);
    expect(delBlocked.body.error.code).toBe('EVENT_HAS_BOOKINGS');
  });

  it('guards POST /:id/seats against INT4 overflow while distinguishing 404, exact MAX_INT4, and concurrent races', async () => {
    const MAX_INT4 = 2_147_483_647;
    const app = createAuthTestApp(open().db);
    const admin = await createRegisteredUser(app, open().db, { email: 'admin@example.com', role: 'ADMIN' });

    const missingNormal = await request(app)
      .post('/api/events/11111111-1111-1111-1111-111111111111/seats')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: 10 });
    expect(missingNormal.status).toBe(404);
    expect(missingNormal.body.error.code).toBe('EVENT_NOT_FOUND');

    const missingMax = await request(app)
      .post('/api/events/11111111-1111-1111-1111-111111111111/seats')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: MAX_INT4 });
    expect(missingMax.status).toBe(404);
    expect(missingMax.body.error.code).toBe('EVENT_NOT_FOUND');

    const evt = await open().db.event.create({
      data: {
        code: 'CAP-1',
        codeKey: 'cap-1',
        name: 'Capacity Test',
        venue: 'Stadium',
        category: 'Sports',
        startsAt: new Date(Date.now() + 48 * 3_600_000),
        pricePaise: 1000n,
        seatsTotal: 10,
        seatsAvailable: 7,
      },
    });

    // Normal valid increment succeeds and preserves seatsTotal - seatsAvailable delta
    const validAdd = await request(app)
      .post(`/api/events/${evt.id}/seats`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: 5 });
    expect(validAdd.status).toBe(200);
    expect(validAdd.body.event.seatsTotal).toBe(15);
    expect(validAdd.body.event.seatsAvailable).toBe(12);

    // Large increment overflow returns 400 VALIDATION_ERROR on additionalSeats without changing counters
    const largeOverflow = await request(app)
      .post(`/api/events/${evt.id}/seats`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: MAX_INT4 });
    expect(largeOverflow.status).toBe(400);
    expect(largeOverflow.body.error.code).toBe('VALIDATION_ERROR');
    expect(largeOverflow.body.error.details).toContainEqual(
      expect.objectContaining({ field: 'additionalSeats' }),
    );
    const afterLargeOverflow = await open().db.event.findUnique({ where: { id: evt.id } });
    expect(afterLargeOverflow!.seatsTotal).toBe(15);
    expect(afterLargeOverflow!.seatsAvailable).toBe(12);

    // Exact MAX_INT4 boundary succeeds
    const exactMax = await request(app)
      .post(`/api/events/${evt.id}/seats`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: MAX_INT4 - 15 });
    expect(exactMax.status).toBe(200);
    expect(exactMax.body.event.seatsTotal).toBe(MAX_INT4);
    expect(exactMax.body.event.seatsAvailable).toBe(MAX_INT4 - 3);

    // One-seat overflow above MAX_INT4 is rejected without changing counters
    const oneSeatOverflow = await request(app)
      .post(`/api/events/${evt.id}/seats`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ additionalSeats: 1 });
    expect(oneSeatOverflow.status).toBe(400);
    expect(oneSeatOverflow.body.error.code).toBe('VALIDATION_ERROR');
    expect(oneSeatOverflow.body.error.details).toContainEqual(
      expect.objectContaining({ field: 'additionalSeats' }),
    );
    const afterOneOverflow = await open().db.event.findUnique({ where: { id: evt.id } });
    expect(afterOneOverflow!.seatsTotal).toBe(MAX_INT4);
    expect(afterOneOverflow!.seatsAvailable).toBe(MAX_INT4 - 3);

    // Concurrent increments that individually fit but collectively exceed MAX_INT4:
    // exactly one succeeds (200) and one rejects (400), regardless of arrival order.
    const raceEvt = await open().db.event.create({
      data: {
        code: 'CAP-RACE',
        codeKey: 'cap-race',
        name: 'Capacity Race',
        venue: 'Arena',
        category: 'Sports',
        startsAt: new Date(Date.now() + 48 * 3_600_000),
        pricePaise: 1000n,
        seatsTotal: 10,
        seatsAvailable: 6,
      },
    });

    const firstDelta = 1_500_000_000;
    const secondDelta = 1_000_000_000;
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/events/${raceEvt.id}/seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ additionalSeats: firstDelta }),
      request(app)
        .post(`/api/events/${raceEvt.id}/seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ additionalSeats: secondDelta }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 400]);
    const winner = r1.status === 200 ? r1 : r2;
    const loser = r1.status === 400 ? r1 : r2;

    expect(loser.body.error.code).toBe('VALIDATION_ERROR');
    expect(loser.body.error.details).toContainEqual(
      expect.objectContaining({ field: 'additionalSeats' }),
    );

    const finalRaceRow = await open().db.event.findUnique({ where: { id: raceEvt.id } });
    expect(finalRaceRow!.seatsTotal).toBe(winner.body.event.seatsTotal);
    expect(finalRaceRow!.seatsAvailable).toBe(winner.body.event.seatsAvailable);
    expect([10 + firstDelta, 10 + secondDelta]).toContain(finalRaceRow!.seatsTotal);
    expect(finalRaceRow!.seatsAvailable).toBe(finalRaceRow!.seatsTotal - 4);
  });
});
