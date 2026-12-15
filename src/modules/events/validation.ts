import {
  collectUnknownKeys,
  isPlainObject,
  validateTrimmedString,
  type ValidationDetail,
  type ValidationResult,
} from '../../lib/validation.js';

export const MAX_EVENT_PRICE_PAISE = 100_000_000;
export const MAX_INT4 = 2_147_483_647;
const MAX_DESCRIPTION_CHARACTERS = 2000;

const ISO_OFFSET_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * Validates an ISO 8601 timestamp string that includes an explicit offset (D-49)
 * and represents a real calendar date/time.
 */
export function validateIsoOffsetTimestamp(value: unknown, field: string): ValidationResult<Date> {
  if (typeof value !== 'string') {
    return { ok: false, errors: [{ field, message: `${field} must be an ISO 8601 timestamp string.` }] };
  }

  const trimmed = value.trim();
  const match = ISO_OFFSET_PATTERN.exec(trimmed);
  if (match === null) {
    return {
      ok: false,
      errors: [{ field, message: `${field} must be an ISO 8601 timestamp with explicit offset.` }],
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[9] !== undefined ? Number(match[9]) : 0;
  const offsetMinute = match[10] !== undefined ? Number(match[10]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    return { ok: false, errors: [{ field, message: `${field} is not a valid date/time.` }] };
  }

  // Verify calendar validity without JS Date rollover (e.g., reject Feb 30).
  const checkUtc = new Date(Date.UTC(year, month - 1, day));
  if (
    checkUtc.getUTCFullYear() !== year ||
    checkUtc.getUTCMonth() !== month - 1 ||
    checkUtc.getUTCDate() !== day
  ) {
    return { ok: false, errors: [{ field, message: `${field} is not a valid calendar date.` }] };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, errors: [{ field, message: `${field} is not a valid timestamp.` }] };
  }

  return { ok: true, value: parsed };
}

function validatePricePaise(value: unknown, field = 'pricePaise'): ValidationResult<bigint> {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return { ok: false, errors: [{ field, message: `${field} must be an integer.` }] };
  }
  if (value < 0 || value > MAX_EVENT_PRICE_PAISE) {
    return {
      ok: false,
      errors: [{ field, message: `${field} must be between 0 and ${MAX_EVENT_PRICE_PAISE}.` }],
    };
  }
  return { ok: true, value: BigInt(value) };
}

function validatePositiveInt4(value: unknown, field: string): ValidationResult<number> {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > MAX_INT4) {
    return { ok: false, errors: [{ field, message: `${field} must be a positive integer.` }] };
  }
  return { ok: true, value };
}

function validateDescription(value: unknown): ValidationResult<string | null> {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, errors: [{ field: 'description', message: 'description must be a string or null.' }] };
  }
  const trimmed = value.trim();
  if ([...trimmed].length > MAX_DESCRIPTION_CHARACTERS) {
    return {
      ok: false,
      errors: [
        {
          field: 'description',
          message: `description must be at most ${MAX_DESCRIPTION_CHARACTERS} characters.`,
        },
      ],
    };
  }
  return { ok: true, value: trimmed.length === 0 ? null : trimmed };
}

export interface CreateEventInput {
  readonly code: string;
  readonly codeKey: string;
  readonly name: string;
  readonly venue: string;
  readonly category: string;
  readonly description: string | null;
  readonly startsAt: Date;
  readonly pricePaise: bigint;
  readonly seatsTotal: number;
}

const CREATE_EVENT_FIELDS = [
  'code',
  'name',
  'venue',
  'category',
  'description',
  'startsAt',
  'pricePaise',
  'seatsTotal',
] as const;

export function validateCreateEventBody(input: unknown): ValidationResult<CreateEventInput> {
  if (!isPlainObject(input)) {
    return { ok: false, errors: [{ field: 'body', message: 'Request body must be a JSON object.' }] };
  }

  const errors: ValidationDetail[] = collectUnknownKeys(input, CREATE_EVENT_FIELDS);

  const code = validateTrimmedString(input.code, 'code', 64);
  const name = validateTrimmedString(input.name, 'name', 150);
  const venue = validateTrimmedString(input.venue, 'venue', 200);
  const category = validateTrimmedString(input.category, 'category', 64);
  const description = validateDescription(input.description);
  const startsAt = validateIsoOffsetTimestamp(input.startsAt, 'startsAt');
  const pricePaise = validatePricePaise(input.pricePaise);
  const seatsTotal = validatePositiveInt4(input.seatsTotal, 'seatsTotal');

  for (const r of [code, name, venue, category, description, startsAt, pricePaise, seatsTotal]) {
    if (!r.ok) errors.push(...r.errors);
  }

  if (
    errors.length > 0 ||
    !code.ok ||
    !name.ok ||
    !venue.ok ||
    !category.ok ||
    !description.ok ||
    !startsAt.ok ||
    !pricePaise.ok ||
    !seatsTotal.ok
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      code: code.value,
      codeKey: code.value.toLowerCase(),
      name: name.value,
      venue: venue.value,
      category: category.value,
      description: description.value,
      startsAt: startsAt.value,
      pricePaise: pricePaise.value,
      seatsTotal: seatsTotal.value,
    },
  };
}

export interface UpdateEventInput {
  readonly code?: string;
  readonly codeKey?: string;
  readonly name?: string;
  readonly venue?: string;
  readonly category?: string;
  readonly description?: string | null;
  readonly startsAt?: Date;
  readonly pricePaise?: bigint;
}

const UPDATE_EVENT_FIELDS = [
  'code',
  'name',
  'venue',
  'category',
  'description',
  'startsAt',
  'pricePaise',
] as const;

export function validateUpdateEventBody(input: unknown): ValidationResult<UpdateEventInput> {
  if (!isPlainObject(input)) {
    return { ok: false, errors: [{ field: 'body', message: 'Request body must be a JSON object.' }] };
  }

  const keys = Object.keys(input);
  if (keys.length === 0) {
    return {
      ok: false,
      errors: [{ field: 'body', message: 'At least one updatable field is required.' }],
    };
  }

  const errors: ValidationDetail[] = collectUnknownKeys(input, UPDATE_EVENT_FIELDS);
  const out: {
    code?: string;
    codeKey?: string;
    name?: string;
    venue?: string;
    category?: string;
    description?: string | null;
    startsAt?: Date;
    pricePaise?: bigint;
  } = {};

  if ('code' in input) {
    const r = validateTrimmedString(input.code, 'code', 64);
    if (!r.ok) errors.push(...r.errors);
    else {
      out.code = r.value;
      out.codeKey = r.value.toLowerCase();
    }
  }
  if ('name' in input) {
    const r = validateTrimmedString(input.name, 'name', 150);
    if (!r.ok) errors.push(...r.errors);
    else out.name = r.value;
  }
  if ('venue' in input) {
    const r = validateTrimmedString(input.venue, 'venue', 200);
    if (!r.ok) errors.push(...r.errors);
    else out.venue = r.value;
  }
  if ('category' in input) {
    const r = validateTrimmedString(input.category, 'category', 64);
    if (!r.ok) errors.push(...r.errors);
    else out.category = r.value;
  }
  if ('description' in input) {
    const r = validateDescription(input.description);
    if (!r.ok) errors.push(...r.errors);
    else out.description = r.value;
  }
  if ('startsAt' in input) {
    const r = validateIsoOffsetTimestamp(input.startsAt, 'startsAt');
    if (!r.ok) errors.push(...r.errors);
    else out.startsAt = r.value;
  }
  if ('pricePaise' in input) {
    const r = validatePricePaise(input.pricePaise);
    if (!r.ok) errors.push(...r.errors);
    else out.pricePaise = r.value;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: out };
}

export function validateAddSeatsBody(input: unknown): ValidationResult<{ readonly additionalSeats: number }> {
  if (!isPlainObject(input)) {
    return { ok: false, errors: [{ field: 'body', message: 'Request body must be a JSON object.' }] };
  }

  const errors: ValidationDetail[] = collectUnknownKeys(input, ['additionalSeats']);
  const seats = validatePositiveInt4(input.additionalSeats, 'additionalSeats');
  if (!seats.ok) errors.push(...seats.errors);

  if (errors.length > 0 || !seats.ok) {
    return { ok: false, errors };
  }

  return { ok: true, value: { additionalSeats: seats.value } };
}

export interface EventSearchQuery {
  readonly q?: string;
  readonly category?: string;
  readonly startsFrom?: Date;
  readonly startsTo?: Date;
  readonly minPricePaise?: bigint;
  readonly maxPricePaise?: bigint;
}

const SEARCH_QUERY_FIELDS = [
  'q',
  'category',
  'startsFrom',
  'startsTo',
  'minPricePaise',
  'maxPricePaise',
] as const;

function parseQueryPrice(raw: unknown, field: string): ValidationResult<bigint | undefined> {
  if (raw === undefined || raw === '') return { ok: true, value: undefined };
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    return { ok: false, errors: [{ field, message: `${field} must be a non-negative integer.` }] };
  }
  const num = Number(raw.trim());
  if (!Number.isSafeInteger(num) || num < 0 || num > MAX_EVENT_PRICE_PAISE) {
    return {
      ok: false,
      errors: [{ field, message: `${field} must be between 0 and ${MAX_EVENT_PRICE_PAISE}.` }],
    };
  }
  return { ok: true, value: BigInt(num) };
}

export function validateEventSearchQuery(query: Record<string, unknown>): ValidationResult<EventSearchQuery> {
  const errors: ValidationDetail[] = collectUnknownKeys(query, SEARCH_QUERY_FIELDS);
  const out: {
    q?: string;
    category?: string;
    startsFrom?: Date;
    startsTo?: Date;
    minPricePaise?: bigint;
    maxPricePaise?: bigint;
  } = {};

  if (query.q !== undefined) {
    if (typeof query.q !== 'string') {
      errors.push({ field: 'q', message: 'q must be a string.' });
    } else if (query.q.trim().length > 0) {
      out.q = query.q.trim();
    }
  }

  if (query.category !== undefined) {
    if (typeof query.category !== 'string') {
      errors.push({ field: 'category', message: 'category must be a string.' });
    } else if (query.category.trim().length > 0) {
      out.category = query.category.trim();
    }
  }

  if (query.startsFrom !== undefined && query.startsFrom !== '') {
    const r = validateIsoOffsetTimestamp(query.startsFrom, 'startsFrom');
    if (!r.ok) errors.push(...r.errors);
    else out.startsFrom = r.value;
  }

  if (query.startsTo !== undefined && query.startsTo !== '') {
    const r = validateIsoOffsetTimestamp(query.startsTo, 'startsTo');
    if (!r.ok) errors.push(...r.errors);
    else out.startsTo = r.value;
  }

  if (out.startsFrom !== undefined && out.startsTo !== undefined && out.startsFrom > out.startsTo) {
    errors.push({ field: 'startsFrom', message: 'startsFrom must not be after startsTo.' });
  }

  const minPrice = parseQueryPrice(query.minPricePaise, 'minPricePaise');
  if (!minPrice.ok) errors.push(...minPrice.errors);
  else if (minPrice.value !== undefined) out.minPricePaise = minPrice.value;

  const maxPrice = parseQueryPrice(query.maxPricePaise, 'maxPricePaise');
  if (!maxPrice.ok) errors.push(...maxPrice.errors);
  else if (maxPrice.value !== undefined) out.maxPricePaise = maxPrice.value;

  if (
    out.minPricePaise !== undefined &&
    out.maxPricePaise !== undefined &&
    out.minPricePaise > out.maxPricePaise
  ) {
    errors.push({ field: 'minPricePaise', message: 'minPricePaise must not exceed maxPricePaise.' });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: out };
}

/**
 * Escapes LIKE/ILIKE wildcard characters (%, _, \) for safe literal matching (D-41).
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
