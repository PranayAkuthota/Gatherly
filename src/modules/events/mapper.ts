export interface EventRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly venue: string;
  readonly category: string;
  readonly description: string | null;
  readonly startsAt: Date;
  readonly pricePaise: bigint;
  readonly seatsTotal: number;
  readonly seatsAvailable: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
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

/**
 * Explicit response mapper converting monetary BIGINT paise to a decimal string (D-24, D-25, D-50)
 * and dates to UTC ISO 8601 strings (D-49).
 */
export function toEventResponse(event: EventRecord): EventResponse {
  return {
    id: event.id,
    code: event.code,
    name: event.name,
    venue: event.venue,
    category: event.category,
    description: event.description,
    startsAt: event.startsAt.toISOString(),
    pricePaise: event.pricePaise.toString(),
    seatsTotal: event.seatsTotal,
    seatsAvailable: event.seatsAvailable,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}
