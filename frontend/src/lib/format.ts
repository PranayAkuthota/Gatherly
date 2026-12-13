export const MAX_PRICE_PAISE = 100_000_000;

const inrWholeFormatter = new Intl.NumberFormat('en-IN');

/**
 * Formats an integer paise decimal string using BigInt arithmetic (D-24, D-25).
 * Returns "Free" for "0".
 */
export function formatPaise(paiseStr: string): string {
  const value = BigInt(paiseStr);
  if (value === 0n) return 'Free';

  const rupees = value / 100n;
  const paise = value % 100n;
  const formattedRupees = inrWholeFormatter.format(rupees);

  if (paise === 0n) {
    return `₹${formattedRupees}`;
  }
  return `₹${formattedRupees}.${paise.toString().padStart(2, '0')}`;
}

export function multiplyPaiseToFormatted(unitPaiseStr: string, quantity: number): string {
  if (!Number.isInteger(quantity) || quantity < 0) return formatPaise('0');
  const total = BigInt(unitPaiseStr) * BigInt(quantity);
  return formatPaise(total.toString());
}

/**
 * Converts a rupee input string (e.g. "499.50", "500", "0") into integer paise without float drift.
 * Returns null if invalid or outside 0..100,000,000 paise.
 */
export function rupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paise = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < 0 || paise > MAX_PRICE_PAISE) {
    return null;
  }
  return paise;
}

export function paiseToRupeesInput(paiseStr: string): string {
  const value = BigInt(paiseStr);
  const rupees = value / 100n;
  const paise = value % 100n;
  if (paise === 0n) return rupees.toString();
  return `${rupees.toString()}.${paise.toString().padStart(2, '0')}`;
}

export function formatDateTime(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function toLocalDateTimeInput(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localDateTimeInputToIso(localValue: string): string | null {
  if (!localValue.trim()) return null;
  const parsed = new Date(localValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function dateInputToIsoRange(dateStr: string, boundary: 'start' | 'end'): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date =
    boundary === 'start'
      ? new Date(year, month - 1, day, 0, 0, 0, 0)
      : new Date(year, month - 1, day, 23, 59, 59, 999);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export type QuantityParseResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: 'empty' | 'invalid' | 'exceeds'; readonly message: string };

/**
 * Strictly parses a raw ticket quantity string against available inventory without clamping.
 */
export function parseQuantityInput(raw: string, seatsAvailable: number): QuantityParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      message: `Enter a quantity between 1 and ${seatsAvailable}.`,
    };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Ticket quantity must be a positive whole number.',
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Ticket quantity must be at least 1.',
    };
  }
  if (parsed > seatsAvailable) {
    return {
      ok: false,
      reason: 'exceeds',
      message: `Only ${seatsAvailable} ${seatsAvailable === 1 ? 'seat is' : 'seats are'} available.`,
    };
  }
  return { ok: true, value: parsed };
}
