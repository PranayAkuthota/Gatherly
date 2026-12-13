export type Role = 'CUSTOMER' | 'ADMIN';
export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface UserResponse {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
  readonly createdAt: string;
}

export interface LoginResponse {
  readonly token: string;
  readonly expiresAt: string;
}

export interface EventResponse {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly venue: string;
  readonly category: string;
  readonly description: string | null;
  readonly startsAt: string;
  readonly pricePaise: string;
  readonly seatsTotal: number;
  readonly seatsAvailable: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookingResponse {
  readonly id: string;
  readonly userId: string;
  readonly eventId: string;
  readonly quantity: number;
  readonly unitPricePaise: string;
  readonly totalPricePaise: string;
  readonly eventName: string;
  readonly eventVenue: string;
  readonly eventStartsAt: string;
  readonly status: BookingStatus;
  readonly bookedAt: string;
  readonly cancelledAt: string | null;
}

export interface ApiErrorDetail {
  readonly field: string;
  readonly message: string;
}

export interface ApiErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly ApiErrorDetail[];
  };
}

export interface EventSearchFilters {
  readonly q?: string;
  readonly category?: string;
  readonly startsFrom?: string;
  readonly startsTo?: string;
  readonly minPricePaise?: string;
  readonly maxPricePaise?: string;
}

export interface CreateEventPayload {
  readonly code: string;
  readonly name: string;
  readonly venue: string;
  readonly category: string;
  readonly description?: string | null;
  readonly startsAt: string;
  readonly pricePaise: number;
  readonly seatsTotal: number;
}

export interface UpdateEventPayload {
  readonly code?: string;
  readonly name?: string;
  readonly venue?: string;
  readonly category?: string;
  readonly description?: string | null;
  readonly startsAt?: string;
  readonly pricePaise?: number;
}
