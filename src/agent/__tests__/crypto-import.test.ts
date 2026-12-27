import { describe, expect, it } from 'vitest';
import { decryptText, encryptText } from '../../lib/crypto';
import { parseCSV } from '../../lib/csv';
import { autoMap, detectHeaderRow, draftsFromCsv } from '../../lib/importer';
import { defaultRuleRows, normalizeMerchant } from '../../lib/merchants';
import { parseStatementLines } from '../../lib/statement';

describe('AES-GCM + PBKDF2 encryption', () => {
  it('round-trips and never exposes plaintext in the envelope', async () => {
    const secret = JSON.stringify({ balance: '₹12,34,567.89', note: 'private' });
    const env = await encryptText(secret, 'correct horse battery staple', 1000);
    expect(env).not.toContain('private');
    expect(env).not.toContain('12,34,567');
    expect(await decryptText(env, 'correct horse battery staple')).toBe(secret);
  });

  it('rejects a wrong passphrase and uses a fresh salt/iv every time', async () => {
    const a = await encryptText('hello', 'pass-1', 1000);
    const b = await encryptText('hello', 'pass-1', 1000);
    expect(a).not.toBe(b);
    await expect(decryptText(a, 'pass-2')).rejects.toThrow(/Wrong passphrase/);
    await expect(decryptText('not json', 'pass-1')).rejects.toThrow();
  });
});

describe('CSV statement importer', () => {
  const csv = [
    'HDFC Bank Statement,,,,,',
    'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
    '05/11/25,UPI-ZOMATO-zomato@hdfcbank-402312345678,402312345678,05/11/25,"1,240.50",,"85,000.00"',
    '06/11/25,NEFT CR-ACME TECH-SALARY,SAL001,06/11/25,,"1,10,000.00","1,95,000.00"',
    '07/11/25,CREDIT CARD BILL PAYMENT ICICI,,07/11/25,"15,000.00",,"1,80,000.00"',
  ].join('\n');

  it('detects the header row and maps Indian bank columns automatically', () => {
    const rows = parseCSV(csv);
    const h = detectHeaderRow(rows);
    expect(h).toBe(1);
    const map = autoMap(rows[h]);
    expect(map.date).toBe(0);
    expect(map.desc).toBe(1);
    expect(map.debit).toBe(4);
    expect(map.credit).toBe(5);
    expect(map.balance).toBe(6);
  });

  it('builds categorised drafts, flags transfers and marks duplicates on re-import', () => {
    const rows = parseCSV(csv);
    const h = detectHeaderRow(rows);
    const map = autoMap(rows[h]);
    const opts = { accountId: 'bank', accountIsCard: false, rules: defaultRuleRows(), existing: new Set<string>() };
    const drafts = draftsFromCsv(rows.slice(h + 1), map, opts);
    expect(drafts).toHaveLength(3);
    expect(drafts[0]).toMatchObject({ date: '2025-11-05', amountPaise: -124050, merchant: 'Zomato', category: 'Food & Dining', mode: 'UPI' });
    expect(drafts[1]).toMatchObject({ amountPaise: 11000000, category: 'Salary' });
    expect(drafts[2].isTransfer).toBe(true); // card bill payment = own-account transfer

    const again = draftsFromCsv(rows.slice(h + 1), map, { ...opts, existing: new Set(drafts.map((d) => d.hash)) });
    expect(again.every((d) => d.duplicate && !d.include)).toBe(true);
  });

  it('cleans messy UPI narrations into merchant names', () => {
    expect(normalizeMerchant('UPI/402312345678/ZOMATO ORDER/zomato@hdfcbank/HDFC')).toBe('Zomato');
    expect(normalizeMerchant('UPI-RAMESH KUMAR-ramesh@okaxis-9876543210')).toBe('Ramesh Kumar');
  });
});

describe('client-side statement text parser', () => {
  it('parses a bank statement with balance-based debit/credit detection', () => {
    const lines = [
      'HDFC BANK Statement of Account',
      'Date Narration Ref Value Dt Withdrawal Deposit Balance',
      '05/11/25 UPI-ZOMATO-zomato@hdfcbank 402312345678 05/11/25 1,240.50 0.00 83,759.50',
      '06/11/25 NEFT CR-ACME TECH SALARY SAL001 06/11/25 0.00 1,10,000.00 1,93,759.50',
      'Page 1 of 3',
    ];
    const rows = parseStatementLines(lines, { isCreditCard: false });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: '2025-11-05', amountPaise: -124050 });
    expect(rows[1]).toMatchObject({ date: '2025-11-06', amountPaise: 11000000, balancePaise: 19375950 });
  });

  it('parses credit-card statements where Cr marks payments and refunds', () => {
    const lines = ['12/11/2025 AMAZON PAY INDIA BENGALURU 2,499.00', '15/11/2025 PAYMENT RECEIVED THANK YOU 10,000.00 Cr', '18/11/2025 SWIGGY 349.50'];
    const rows = parseStatementLines(lines, { isCreditCard: true });
    expect(rows.map((r) => r.amountPaise)).toEqual([-249900, 1000000, -34950]);
  });
});
