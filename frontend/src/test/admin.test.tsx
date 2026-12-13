import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonResponse, makeTestJwt, renderAppAt } from './testUtils';
import type { EventResponse } from '../types/api';

const FUTURE_ISO = new Date(Date.now() + 72 * 3_600_000).toISOString();

describe('Admin event management flows and route protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides Admin navigation and blocks /admin route for CUSTOMER users', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('CUSTOMER');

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
        return jsonResponse({ events: [] });
      }),
    );

    renderAppAt(['/admin']);
    await user.type(screen.getByLabelText(/email address/i), 'cust@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /admin access required/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument();
  });

  it('creates, edits (without seats), adds seats, and deletes events as ADMIN', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('ADMIN');
    let events: EventResponse[] = [];
    let lastPatchBody: Record<string, unknown> | null = null;

    const createdEvent: EventResponse = {
      id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      code: 'TECH-26',
      name: 'React Conf',
      venue: 'Convention Hall',
      category: 'Tech',
      description: 'Annual conference',
      startsAt: FUTURE_ISO,
      pricePaise: '150000',
      seatsTotal: 100,
      seatsAvailable: 100,
      createdAt: FUTURE_ISO,
      updatedAt: FUTURE_ISO,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/login') {
          return jsonResponse({
            token,
            expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          });
        }
        if (url === '/api/events' && method === 'GET') {
          return jsonResponse({ events });
        }
        if (url === '/api/events' && method === 'POST') {
          events = [createdEvent];
          return jsonResponse({ event: createdEvent }, 201);
        }
        if (url === `/api/events/${createdEvent.id}` && method === 'PATCH') {
          lastPatchBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          const updated = { ...events[0]!, ...lastPatchBody };
          events = [updated];
          return jsonResponse({ event: updated });
        }
        if (url === `/api/events/${createdEvent.id}/seats` && method === 'POST') {
          const updated = {
            ...events[0]!,
            seatsTotal: events[0]!.seatsTotal + 25,
            seatsAvailable: events[0]!.seatsAvailable + 25,
          };
          events = [updated];
          return jsonResponse({ event: updated });
        }
        if (url === `/api/events/${createdEvent.id}` && method === 'DELETE') {
          events = [];
          return jsonResponse(undefined, 204);
        }
        return jsonResponse({}, 404);
      }),
    );

    renderAppAt(['/admin']);
    await user.type(screen.getByLabelText(/email address/i), 'admin@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /admin event management/i })).toBeInTheDocument();

    // Create event
    await user.click(screen.getByRole('button', { name: /create event/i }));
    await user.type(screen.getByLabelText(/event code/i), 'TECH-26');
    await user.type(screen.getByLabelText(/^category$/i), 'Tech');
    await user.type(screen.getByLabelText(/event name/i), 'React Conf');
    await user.type(screen.getByLabelText(/venue/i), 'Convention Hall');
    await user.type(screen.getByLabelText(/start date & time/i), '2026-12-28T18:00');
    await user.clear(screen.getByLabelText(/price/i));
    await user.type(screen.getByLabelText(/price/i), '1500');
    await user.clear(screen.getByLabelText(/total seats/i));
    await user.type(screen.getByLabelText(/total seats/i), '100');
    await user.click(screen.getByRole('button', { name: /save event/i }));

    expect(await screen.findByText('React Conf')).toBeInTheDocument();

    // Edit event name only (must not send seatsTotal/seatsAvailable)
    await user.click(screen.getByRole('button', { name: /edit react conf/i }));
    const nameInput = screen.getByLabelText(/event name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'React Conf 2026');
    await user.click(screen.getByRole('button', { name: /update event/i }));

    expect(await screen.findByText('React Conf 2026')).toBeInTheDocument();
    expect(lastPatchBody).toEqual({ name: 'React Conf 2026' });

    // Add seats
    await user.click(screen.getByRole('button', { name: /add seats to react conf 2026/i }));
    const seatsInput = screen.getByLabelText(/additional seats/i);
    await user.clear(seatsInput);
    await user.type(seatsInput, '25');
    await user.click(screen.getByRole('button', { name: /confirm add seats/i }));

    await waitFor(() => {
      expect(screen.getByText(/125 \/ 125/)).toBeInTheDocument();
    });

    // Delete event
    await user.click(screen.getByRole('button', { name: /delete react conf 2026/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /delete event/i }));

    await waitFor(() => {
      expect(screen.queryByText('React Conf 2026')).not.toBeInTheDocument();
    });
  });
});
