import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonResponse, makeTestJwt, renderAppAt } from './testUtils';

describe('Authentication UI flows', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a user, navigates to login, logs in with in-memory JWT only, and logs out', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('CUSTOMER');
    const setLocalSpy = vi.spyOn(Storage.prototype, 'setItem');

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/register') {
        return jsonResponse(
          {
            user: {
              id: '11111111-1111-1111-1111-111111111111',
              name: 'Alice',
              email: 'alice@example.com',
              role: 'CUSTOMER',
              createdAt: '2026-12-13T10:00:00.000Z',
            },
          },
          201,
        );
      }
      if (url === '/api/auth/login') {
        return jsonResponse({
          token,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      if (url === '/api/events') {
        return jsonResponse({ events: [] });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt(['/register']);

    await user.type(screen.getByLabelText(/full name/i), 'Alice');
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByText(/account created successfully/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /sign in to gatherly/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(setLocalSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    await user.click(screen.getByRole('button', { name: /log out/i }));
    expect(await screen.findByRole('heading', { name: /sign in to gatherly/i })).toBeInTheDocument();
    expect(screen.getByText(/logged out/i)).toBeInTheDocument();
  });

  it('displays 409 EMAIL_TAKEN on registration and 429 RATE_LIMITED with Retry-After on login', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/register') {
          return jsonResponse(
            { error: { code: 'EMAIL_TAKEN', message: 'An account with this email already exists.' } },
            409,
          );
        }
        if (url === '/api/auth/login') {
          return jsonResponse(
            { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } },
            429,
            { 'Retry-After': '45' },
          );
        }
        return jsonResponse({}, 404);
      }),
    );

    renderAppAt(['/register']);
    await user.type(screen.getByLabelText(/full name/i), 'Alice');
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);

    await user.click(screen.getAllByRole('link', { name: /sign in/i })[0]!);
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/45 seconds/i);
  });

  it('clears in-memory session and prompts re-login when API returns 401', async () => {
    const user = userEvent.setup();
    const token = makeTestJwt('CUSTOMER');
    let eventCallCount = 0;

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
        if (url.startsWith('/api/events')) {
          eventCallCount += 1;
          if (eventCallCount === 1) {
            return jsonResponse({ events: [] });
          }
          return jsonResponse(
            { error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' } },
            401,
          );
        }
        return jsonResponse({}, 404);
      }),
    );

    renderAppAt(['/login']);
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await screen.findByRole('heading', { name: /upcoming events/i });
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to gatherly/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/session has expired/i)).toBeInTheDocument();
  });
});
