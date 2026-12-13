export type BookingStatusValue = 'CONFIRMED' | 'CANCELLED';

export interface BookingRecord {
  readonly id: string;
  readonly userId: string;
  readonly eventId: string;
  readonly quantity: number;
  readonly unitPricePaise: bigint;
  readonly totalPricePaise: bigint;
  readonly eventName: string;
  readonly eventVenue: string;
  readonly eventStartsAt: Date;
  readonly status: BookingStatusValue;
  readonly bookedAt: Date;
  readonly cancelledAt: Date | null;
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
  readonly status: BookingStatusValue;
  readonly bookedAt: string;
  readonly cancelledAt: string | null;
}

/**
 * Explicit booking response mapper converting BIGINT monetary fields to decimal strings (D-24, D-25).
 */
export function toBookingResponse(booking: BookingRecord): BookingResponse {
  return {
    id: booking.id,
    userId: booking.userId,
    eventId: booking.eventId,
    quantity: booking.quantity,
    unitPricePaise: booking.unitPricePaise.toString(),
    totalPricePaise: booking.totalPricePaise.toString(),
    eventName: booking.eventName,
    eventVenue: booking.eventVenue,
    eventStartsAt: booking.eventStartsAt.toISOString(),
    status: booking.status,
    bookedAt: booking.bookedAt.toISOString(),
    cancelledAt: booking.cancelledAt !== null ? booking.cancelledAt.toISOString() : null,
  };
}
