import type {
  ApiErrorDetail,
  ApiErrorEnvelope,
  BookingResponse,
  CreateEventPayload,
  EventResponse,
  EventSearchFilters,
  LoginResponse,
  UpdateEventPayload,
  UserResponse,
} from '../types/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: readonly ApiErrorDetail[];
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    details: readonly ApiErrorDetail[] = [],
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

async function apiFetch<T>(
  path: string,
  options: {
    readonly method?: string;
    readonly token?: string;
    readonly body?: unknown;
    readonly notifyOn401?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token !== undefined) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the Gatherly server. Please check your connection.');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const envelope = data as Partial<ApiErrorEnvelope> | null;
    const errObj = envelope?.error;
    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfterSeconds =
      retryAfterHeader !== null && /^\d+$/.test(retryAfterHeader.trim())
        ? Number(retryAfterHeader.trim())
        : undefined;

    if (response.status === 401 && options.notifyOn401 !== false && onUnauthorizedHandler !== null) {
      onUnauthorizedHandler();
    }

    throw new ApiError(
      response.status,
      errObj?.code ?? 'HTTP_ERROR',
      errObj?.message ?? `Request failed with status ${response.status}.`,
      errObj?.details ?? [],
      retryAfterSeconds,
    );
  }

  return data as T;
}

export async function registerUser(payload: {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}): Promise<{ readonly user: UserResponse }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: payload,
    notifyOn401: false,
  });
}

export async function loginUser(payload: {
  readonly email: string;
  readonly password: string;
}): Promise<LoginResponse> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: payload,
    notifyOn401: false,
  });
}

export async function listEvents(
  token: string,
  filters: EventSearchFilters = {},
): Promise<{ readonly events: readonly EventResponse[] }> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.category) params.set('category', filters.category);
  if (filters.startsFrom) params.set('startsFrom', filters.startsFrom);
  if (filters.startsTo) params.set('startsTo', filters.startsTo);
  if (filters.minPricePaise !== undefined && filters.minPricePaise !== '') {
    params.set('minPricePaise', filters.minPricePaise);
  }
  if (filters.maxPricePaise !== undefined && filters.maxPricePaise !== '') {
    params.set('maxPricePaise', filters.maxPricePaise);
  }
  const qs = params.toString();
  return apiFetch(`/api/events${qs ? `?${qs}` : ''}`, { token });
}

export async function getEvent(
  token: string,
  eventId: string,
): Promise<{ readonly event: EventResponse }> {
  return apiFetch(`/api/events/${encodeURIComponent(eventId)}`, { token });
}

export async function createEvent(
  token: string,
  payload: CreateEventPayload,
): Promise<{ readonly event: EventResponse }> {
  return apiFetch('/api/events', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function updateEvent(
  token: string,
  eventId: string,
  payload: UpdateEventPayload,
): Promise<{ readonly event: EventResponse }> {
  return apiFetch(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export async function addEventSeats(
  token: string,
  eventId: string,
  additionalSeats: number,
): Promise<{ readonly event: EventResponse }> {
  return apiFetch(`/api/events/${encodeURIComponent(eventId)}/seats`, {
    method: 'POST',
    token,
    body: { additionalSeats },
  });
}

export async function deleteEvent(token: string, eventId: string): Promise<void> {
  return apiFetch(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function createBooking(
  token: string,
  payload: { readonly eventId: string; readonly quantity: number },
): Promise<{ readonly booking: BookingResponse }> {
  return apiFetch('/api/bookings', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function listMyBookings(
  token: string,
): Promise<{ readonly bookings: readonly BookingResponse[] }> {
  return apiFetch('/api/bookings/me', { token });
}

export async function cancelBooking(
  token: string,
  bookingId: string,
): Promise<{ readonly booking: BookingResponse }> {
  return apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    token,
  });
}

export function formatApiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.retryAfterSeconds !== undefined) {
      return `${err.message} Try again in ${err.retryAfterSeconds} seconds.`;
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}
