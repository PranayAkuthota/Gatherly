import {
  collectUnknownKeys,
  isPlainObject,
  validateUuid,
  type ValidationDetail,
  type ValidationResult,
} from '../../lib/validation.js';

const MAX_INT4 = 2_147_483_647;

export interface CreateBookingInput {
  readonly eventId: string;
  readonly quantity: number;
}

export function validateCreateBookingBody(input: unknown): ValidationResult<CreateBookingInput> {
  if (!isPlainObject(input)) {
    return { ok: false, errors: [{ field: 'body', message: 'Request body must be a JSON object.' }] };
  }

  const errors: ValidationDetail[] = collectUnknownKeys(input, ['eventId', 'quantity']);
  const eventId = validateUuid(input.eventId, 'eventId');
  if (!eventId.ok) errors.push(...eventId.errors);

  const rawQuantity = input.quantity;
  if (
    typeof rawQuantity !== 'number' ||
    !Number.isSafeInteger(rawQuantity) ||
    rawQuantity < 1 ||
    rawQuantity > MAX_INT4
  ) {
    errors.push({ field: 'quantity', message: 'quantity must be a positive integer.' });
  }

  if (
    errors.length > 0 ||
    !eventId.ok ||
    typeof rawQuantity !== 'number' ||
    !Number.isSafeInteger(rawQuantity)
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      eventId: eventId.value,
      quantity: rawQuantity,
    },
  };
}
