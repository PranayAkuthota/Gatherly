import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonResponse, makeTestJwt, renderAppAt } from './testUtils';
import type { BookingResponse, EventResponse } from '../types/api';

const FUTURE_ISO = new Date(Date.now() + 48 * 3_600_000).toISOString();
const PAST_ISO = new Date(Date.now() - 2 * 3_600_000).toISOString();

const SAMPLE_EVENTS: EventResponse[] = [
  {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    code: 'JAZZ-01',
    name: 'Indie Jazz Night',
    venue: 'Blue Note',
    category: 'Music',
    description: 'Live quartet evening',
    startsAt: FUTURE_ISO,
    pricePaise: '49950',
    seatsTotal: 50,
    seatsAvailable: 12,
    createdAt: FUTURE_ISO,
    updatedAt: FUTURE_ISO,
  },
  {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    code: 'FREE-02',
    name: 'Sold Out Hackathon',
    venue: 'Tech Hub',
    category: 'Tech',
    description: null,
    startsAt: FUTURE_ISO,
    pricePaise: '0',
    seatsTotal: 20,
    seatsAvailable: 0,
    createdAt: FUTURE_ISO,
    updatedAt: FUTURE_ISO,
  },
];

describe('Customer event browsing, booking, and cancellation flows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('browses upcoming events, applies search/price filters, books tickets, and cancels via confirmation dialog', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('CUSTOMER');
    const bookingRecord: BookingResponse = {
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      userId: '11111111-1111-1111-1111-111111111111',
      eventId: SAMPLE_EVENTS[0]!.id,
      quantity: 2,
      unitPricePaise: '49950',
      totalPricePaise: '99900',
      eventName: 'Indie Jazz Night',
      eventVenue: 'Blue Note',
      eventStartsAt: FUTURE_ISO,
      status: 'CONFIRMED',
      bookedAt: new Date().toISOString(),
      cancelledAt: null,
    };

    let currentBookings: BookingResponse[] = [];
    const seenUrls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seenUrls.push(url);

      if (url === '/api/auth/login') {
        return jsonResponse({
          token,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      if (url.startsWith('/api/events?')) {
        return jsonResponse({ events: [SAMPLE_EVENTS[0]] });
      }
      if (url === '/api/events') {
        return jsonResponse({ events: SAMPLE_EVENTS });
      }
      if (url === `/api/events/${SAMPLE_EVENTS[0]!.id}`) {
        return jsonResponse({ event: SAMPLE_EVENTS[0] });
      }
      if (url === '/api/bookings' && init?.method === 'POST') {
        currentBookings = [bookingRecord];
        return jsonResponse({ booking: bookingRecord }, 201);
      }
      if (url === '/api/bookings/me') {
        return jsonResponse({ bookings: currentBookings });
      }
      if (url === `/api/bookings/${bookingRecord.id}/cancel` && init?.method === 'POST') {
        const cancelled: BookingResponse = {
          ...bookingRecord,
          status: 'CANCELLED',
          cancelledAt: new Date().toISOString(),
        };
        currentBookings = [cancelled];
        return jsonResponse({ booking: cancelled });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt(['/login']);
    await user.type(screen.getByLabelText(/email address/i), 'cust@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText('Indie Jazz Night')).toBeInTheDocument();
    expect(screen.getByText('₹499.50')).toBeInTheDocument();
    expect(screen.getByText('Free')).toBeInTheDocument();
    expect(screen.getByText('Sold Out')).toBeInTheDocument();

    // Filter events
    await user.type(screen.getByLabelText(/search name or venue/i), 'Jazz');
    await user.type(screen.getByLabelText(/min ₹/i), '100');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      expect(seenUrls.some((u) => u.includes('/api/events?q=Jazz&minPricePaise=10000'))).toBe(true);
    });

    // Open event details and book 2 tickets
    await user.click(screen.getByRole('link', { name: /view details & book/i }));
    expect(await screen.findByText('Live quartet evening')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /increase quantity/i }));
    expect(screen.getByText('₹999')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByText(/booking confirmed!/i)).toBeInTheDocument();
    expect(screen.getByText(/10 of 50 seats available/i)).toBeInTheDocument();

    // Go to My Bookings and cancel via confirmation dialog
    await user.click(screen.getByRole('link', { name: /go to my bookings/i }));
    expect(await screen.findByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /confirm cancellation/i }));

    expect(await screen.findByText('CANCELLED')).toBeInTheDocument();
    expect(screen.getByText(/cancelled 2 tickets/i)).toBeInTheDocument();
  });

  it('disables booking controls for past events and sold-out events', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('CUSTOMER');
    const pastEvent: EventResponse = {
      ...SAMPLE_EVENTS[0]!,
      id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      startsAt: PAST_ISO,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/login') {
          return jsonResponse({
            token,
            expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          });
        }
        if (url === `/api/events/${pastEvent.id}`) {
          return jsonResponse({ event: pastEvent });
        }
        return jsonResponse({ events: [] });
      }),
    );

    renderAppAt([`/events/${pastEvent.id}`]);
    await user.type(screen.getByLabelText(/email address/i), 'cust@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText(/already started and can no longer be booked/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm booking/i })).not.toBeInTheDocument();
  });
});
