import { describe, it, expect } from 'vitest';
import {
  formatPaise,
  multiplyPaiseToFormatted,
  paiseToRupeesInput,
  rupeesToPaise,
} from '../lib/format';

describe('money formatting and conversion without floating-point drift', () => {
  it('formats paise decimal strings accurately', () => {
    expect(formatPaise('0')).toBe('Free');
    expect(formatPaise('49950')).toBe('₹499.50');
    expect(formatPaise('50000')).toBe('₹500');
    expect(formatPaise('100000000')).toBe('₹10,00,000');
    expect(multiplyPaiseToFormatted('49950', 3)).toBe('₹1,498.50');
  });

  it('converts rupee strings to integer paise cleanly', () => {
    expect(rupeesToPaise('0')).toBe(0);
    expect(rupeesToPaise('499.50')).toBe(49950);
    expect(rupeesToPaise('19.99')).toBe(1999);
    expect(rupeesToPaise('1000000')).toBe(100_000_000);
    expect(rupeesToPaise('1000000.01')).toBeNull();
    expect(rupeesToPaise('-5')).toBeNull();
    expect(paiseToRupeesInput('49950')).toBe('499.50');
    expect(paiseToRupeesInput('50000')).toBe('500');
  });
});
