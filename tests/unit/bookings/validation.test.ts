import { describe, it, expect } from 'vitest';
import { validateCreateBookingBody } from '../../../src/modules/bookings/validation.js';
import { toBookingResponse } from '../../../src/modules/bookings/mapper.js';

describe('booking validation and mapper', () => {
  it('validates UUID eventId and positive integer quantity', () => {
    const ok = validateCreateBookingBody({
      eventId: '11111111-1111-1111-1111-111111111111',
      quantity: 3,
    });
    expect(ok).toEqual({
      ok: true,
      value: {
        eventId: '11111111-1111-1111-1111-111111111111',
        quantity: 3,
      },
    });

    expect(validateCreateBookingBody({ eventId: 'bad-id', quantity: 1 }).ok).toBe(false);
    expect(
      validateCreateBookingBody({
        eventId: '11111111-1111-1111-1111-111111111111',
        quantity: 0,
      }).ok,
    ).toBe(false);
    expect(
      validateCreateBookingBody({
        eventId: '11111111-1111-1111-1111-111111111111',
        quantity: 1.5,
      }).ok,
    ).toBe(false);
    expect(
      validateCreateBookingBody({
        eventId: '11111111-1111-1111-1111-111111111111',
        quantity: 2,
        unitPricePaise: 0,
      }).ok,
    ).toBe(false);
  });

  it('maps booking monetary BIGINT fields to decimal strings (D-24, D-25)', () => {
    const mapped = toBookingResponse({
      id: '22222222-2222-2222-2222-222222222222',
      userId: '33333333-3333-3333-3333-333333333333',
      eventId: '11111111-1111-1111-1111-111111111111',
      quantity: 3,
      unitPricePaise: 50000n,
      totalPricePaise: 150000n,
      eventName: 'Concert',
      eventVenue: 'Arena',
      eventStartsAt: new Date('2026-12-25T13:00:00.000Z'),
      status: 'CONFIRMED',
      bookedAt: new Date('2026-12-13T11:00:00.000Z'),
      cancelledAt: null,
    });

    expect(mapped.unitPricePaise).toBe('50000');
    expect(mapped.totalPricePaise).toBe('150000');
    expect(mapped.cancelledAt).toBeNull();
  });
});
