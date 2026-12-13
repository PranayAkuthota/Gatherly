import { describe, it, expect } from 'vitest';
import {
  escapeLikePattern,
  validateCreateEventBody,
  validateUpdateEventBody,
  validateAddSeatsBody,
  validateEventSearchQuery,
} from '../../../src/modules/events/validation.js';
import { toEventResponse } from '../../../src/modules/events/mapper.js';

describe('event validation (D-41, D-42, D-45, D-46, D-49, D-50)', () => {
  it('validates and normalizes create event payload including free events and max price', () => {
    const res = validateCreateEventBody({
      code: '  EVT-2026-A ',
      name: '  Indie Concert  ',
      venue: '  Main Hall  ',
      category: '  Music ',
      description: '  Live show  ',
      startsAt: '2026-12-25T18:30:00+05:30',
      pricePaise: 0,
      seatsTotal: 250,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.code).toBe('EVT-2026-A');
      expect(res.value.codeKey).toBe('evt-2026-a');
      expect(res.value.name).toBe('Indie Concert');
      expect(res.value.pricePaise).toBe(0n);
      expect(res.value.seatsTotal).toBe(250);
      expect(res.value.startsAt.toISOString()).toBe('2026-12-25T13:00:00.000Z');
    }

    const maxPrice = validateCreateEventBody({
      code: 'VIP-1',
      name: 'VIP Gala',
      venue: 'Arena',
      category: 'Gala',
      startsAt: '2026-12-25T18:30:00Z',
      pricePaise: 100_000_000,
      seatsTotal: 10,
    });
    expect(maxPrice.ok).toBe(true);
  });

  it('rejects missing offset timestamps, invalid calendar dates, out-of-range prices, and unknown/seat fields', () => {
    const missingOffset = validateCreateEventBody({
      code: 'E1',
      name: 'Name',
      venue: 'Venue',
      category: 'Tech',
      startsAt: '2026-12-25T18:30:00',
      pricePaise: 1000,
      seatsTotal: 10,
    });
    expect(missingOffset.ok).toBe(false);

    const invalidCalendar = validateCreateEventBody({
      code: 'E1',
      name: 'Name',
      venue: 'Venue',
      category: 'Tech',
      startsAt: '2026-02-30T10:00:00Z',
      pricePaise: 1000,
      seatsTotal: 10,
    });
    expect(invalidCalendar.ok).toBe(false);

    const overPrice = validateCreateEventBody({
      code: 'E1',
      name: 'Name',
      venue: 'Venue',
      category: 'Tech',
      startsAt: '2026-12-25T18:30:00Z',
      pricePaise: 100_000_001,
      seatsTotal: 10,
    });
    expect(overPrice.ok).toBe(false);

    const floatPrice = validateCreateEventBody({
      code: 'E1',
      name: 'Name',
      venue: 'Venue',
      category: 'Tech',
      startsAt: '2026-12-25T18:30:00Z',
      pricePaise: 10.5,
      seatsTotal: 10,
    });
    expect(floatPrice.ok).toBe(false);

    const withSeatsAvailable = validateCreateEventBody({
      code: 'E1',
      name: 'Name',
      venue: 'Venue',
      category: 'Tech',
      startsAt: '2026-12-25T18:30:00Z',
      pricePaise: 1000,
      seatsTotal: 10,
      seatsAvailable: 5,
    });
    expect(withSeatsAvailable.ok).toBe(false);
  });

  it('disallows seatsTotal and seatsAvailable on general event updates (D-45)', () => {
    expect(validateUpdateEventBody({ seatsTotal: 50 }).ok).toBe(false);
    expect(validateUpdateEventBody({ seatsAvailable: 50 }).ok).toBe(false);
    expect(validateUpdateEventBody({}).ok).toBe(false);
    expect(validateUpdateEventBody({ name: ' Updated ' })).toEqual({
      ok: true,
      value: { name: 'Updated' },
    });
  });

  it('validates add-seats payload strictly', () => {
    expect(validateAddSeatsBody({ additionalSeats: 25 })).toEqual({
      ok: true,
      value: { additionalSeats: 25 },
    });
    expect(validateAddSeatsBody({ additionalSeats: 0 }).ok).toBe(false);
    expect(validateAddSeatsBody({ additionalSeats: 1.5 }).ok).toBe(false);
    expect(validateAddSeatsBody({ additionalSeats: 5, extra: true }).ok).toBe(false);
  });

  it('escapes %, _, and \\ in LIKE search patterns (D-41)', () => {
    expect(escapeLikePattern('100%_off\\deal')).toBe('100\\%\\_off\\\\deal');
  });

  it('validates search query filters and rejects inverted ranges', () => {
    const valid = validateEventSearchQuery({
      q: '  Rock_Fest% ',
      category: ' Music ',
      startsFrom: '2026-12-20T00:00:00Z',
      startsTo: '2026-12-30T23:59:59Z',
      minPricePaise: '500',
      maxPricePaise: '5000',
    });
    expect(valid.ok).toBe(true);

    const invertedPrice = validateEventSearchQuery({
      minPricePaise: '5000',
      maxPricePaise: '100',
    });
    expect(invertedPrice.ok).toBe(false);
  });

  it('maps monetary BIGINT pricePaise to decimal string (D-24, D-25)', () => {
    const mapped = toEventResponse({
      id: '11111111-1111-1111-1111-111111111111',
      code: 'EVT-1',
      name: 'Concert',
      venue: 'Hall',
      category: 'Music',
      description: null,
      startsAt: new Date('2026-12-25T13:00:00.000Z'),
      pricePaise: 49950n,
      seatsTotal: 100,
      seatsAvailable: 95,
      createdAt: new Date('2026-12-13T10:00:00.000Z'),
      updatedAt: new Date('2026-12-13T10:00:00.000Z'),
    });

    expect(mapped.pricePaise).toBe('49950');
    expect(typeof mapped.pricePaise).toBe('string');
  });
});
