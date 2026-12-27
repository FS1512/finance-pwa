import { describe, expect, it } from 'vitest';
import { formatCompact, formatMoney, groupDigits, parseAmountToPaise, parseDrCr, sum } from '../../lib/money';
import { addDays, fyOf, fyQuarterRange, fyRange, fyStartYear, nextDayOfMonth, parseDate, parseFY } from '../../lib/dates';

describe('integer paise money math', () => {
  it('parses Indian-formatted strings to exact integer paise', () => {
    expect(parseAmountToPaise('12,34,567.89')).toBe(123456789);
    expect(parseAmountToPaise('₹ 240')).toBe(24000);
    expect(parseAmountToPaise('Rs. 99.5')).toBe(9950);
    expect(parseAmountToPaise('(500.00)')).toBe(-50000);
    expect(parseAmountToPaise('-12.345')).toBe(-1235); // third decimal rounds half up
    expect(parseAmountToPaise('abc')).toBeNull();
    expect(parseAmountToPaise('')).toBeNull();
  });

  it('never drifts like floating point (0.1 + 0.2 === 0.30 exactly)', () => {
    const total = sum([parseAmountToPaise('0.10')!, parseAmountToPaise('0.20')!]);
    expect(total).toBe(30);
    expect(0.1 + 0.2).not.toBe(0.3); // the bug we are avoiding
    expect(formatMoney(total)).toBe('₹0.30');
    // a long sum of 1-rupee-and-paise values stays exact
    const many = Array.from({ length: 1000 }, () => parseAmountToPaise('1.10')!);
    expect(sum(many)).toBe(110000);
  });

  it('formats Indian (lakh/crore) and international grouping', () => {
    expect(formatMoney(123456789)).toBe('₹12,34,567.89');
    expect(formatMoney(123456789, { indian: false })).toBe('₹1,234,567.89');
    expect(formatMoney(-5000050)).toBe('-₹50,000.50');
    expect(formatMoney(100, { decimals: false })).toBe('₹1');
    expect(groupDigits('123456789', true)).toBe('12,34,56,789');
    expect(formatCompact(1234567800)).toBe('₹1.23 Cr');
    expect(formatCompact(450000000, false)).toBe('₹4.5M');
  });

  it('reads Dr/Cr markers', () => {
    expect(parseDrCr('Dr')).toBe('dr');
    expect(parseDrCr('CR')).toBe('cr');
    expect(parseDrCr('')).toBeNull();
  });
});

describe('Indian dates and financial year (Apr-Mar)', () => {
  it('parses DD/MM/YYYY, DD-MM-YY, ISO and month-name dates', () => {
    expect(parseDate('05/11/2025')).toBe('2025-11-05');
    expect(parseDate('5-11-25')).toBe('2025-11-05');
    expect(parseDate('2025-11-05')).toBe('2025-11-05');
    expect(parseDate('05 Nov 2025')).toBe('2025-11-05');
    expect(parseDate('05-Nov-25')).toBe('2025-11-05');
    expect(parseDate('31/02/2025')).toBeNull(); // not a real date
    expect(parseDate('13/13/2025')).toBeNull();
  });

  it('assigns the right Indian financial year', () => {
    expect(fyOf('2026-03-31')).toBe('FY 2025-26');
    expect(fyOf('2026-04-01')).toBe('FY 2026-27');
    expect(fyStartYear('2025-12-15')).toBe(2025);
    expect(fyRange(2025)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    expect(fyQuarterRange(2025, 3)).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(fyQuarterRange(2025, 4)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(parseFY('FY 2025-26')).toBe(2025);
    expect(parseFY('fy25-26')).toBe(2025);
  });

  it('does calendar arithmetic without timezone drift', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(nextDayOfMonth('2026-12-15', 8)).toBe('2027-01-08');
    expect(nextDayOfMonth('2026-12-05', 8)).toBe('2026-12-08');
  });
});
