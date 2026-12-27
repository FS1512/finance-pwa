/**
 * Deterministic "realistic Indian household" sample data, generated relative to today so charts always look alive.
 * Pure (no database access) so it can be used in tests. Row ids all start with "sample-" so they can be removed again.
 */
import { addMonthsKey, daysInMonth, fyStartYear, monthKey, pad2 } from './dates';
import { assignHashes } from './hash';
import { normalizeMerchant } from './merchants';
import type {
  Account,
  Budget,
  EpfEntry,
  Goal,
  Holding,
  PayMode,
  Snapshot,
  TaxBucket,
  TaxEntry,
  Transaction,
} from './types';

export const SAMPLE_PREFIX = 'sample-';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rp = (rupees: number) => Math.round(rupees * 100);

export function generateSample(today: string, now = Date.now()): Snapshot {
  const rnd = mulberry32(20260101);
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const int = (a: number, b: number) => Math.floor(between(a, b + 1));
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
  const ref = () => String(int(100000000000, 999999999999));

  const A = {
    bank: `${SAMPLE_PREFIX}acc-hdfc`,
    card: `${SAMPLE_PREFIX}acc-icici-cc`,
    wallet: `${SAMPLE_PREFIX}acc-wallet`,
    cash: `${SAMPLE_PREFIX}acc-cash`,
  };

  const accounts: Account[] = [
    { id: A.bank, updatedAt: now, name: 'HDFC Savings', type: 'bank', openingPaise: rp(85000) },
    { id: A.card, updatedAt: now, name: 'ICICI Amazon Pay Card', type: 'credit_card', openingPaise: 0, creditLimitPaise: rp(200000), billingDay: 20, dueDay: 8 },
    { id: A.wallet, updatedAt: now, name: 'PhonePe Wallet', type: 'wallet', openingPaise: rp(2000) },
    { id: A.cash, updatedAt: now, name: 'Cash in hand', type: 'cash', openingPaise: rp(3000) },
  ];

  const txs: Omit<Transaction, 'hash'>[] = [];
  let seq = 0;
  const curKey = monthKey(today);

  const add = (
    date: string,
    accountId: string,
    rupees: number,
    description: string,
    category: string,
    mode: PayMode,
    extra: Partial<Transaction> = {}
  ) => {
    if (date > today) return;
    txs.push({
      id: `${SAMPLE_PREFIX}tx-${++seq}`,
      updatedAt: now,
      date,
      amountPaise: rp(rupees),
      accountId,
      merchant: extra.merchant ?? normalizeMerchant(description),
      description,
      category,
      mode,
      tags: [],
      isTransfer: false,
      isRefund: false,
      refNo: '',
      ...extra,
    });
  };

  const dateOf = (key: string, day: number) => {
    const [y, m] = key.split('-').map(Number);
    return `${key}-${pad2(Math.min(day, daysInMonth(y, m)))}`;
  };

  const ccSpend: Record<string, number> = {};
  const addCard = (key: string, day: number, rupees: number, desc: string, category: string, extra: Partial<Transaction> = {}) => {
    const date = dateOf(key, day);
    if (date > today) return;
    // a refund is a credit (+), a purchase is a debit (-)
    add(date, A.card, extra.isRefund ? rupees : -rupees, desc, category, 'Credit Card', extra);
    ccSpend[key] = (ccSpend[key] ?? 0) + (extra.isRefund ? -rupees : rupees);
  };

  const upi = (
    key: string,
    day: number,
    rupees: number,
    merchantDesc: string,
    vpa: string,
    category: string,
    account = A.bank,
    merchant?: string
  ) => {
    const r = ref();
    add(dateOf(key, day), account, -rupees, `UPI/${r}/${merchantDesc}/${vpa}`, category, 'UPI', { refNo: r, ...(merchant ? { merchant } : {}) });
  };

  for (let k = 5; k >= 0; k--) {
    const key = addMonthsKey(curKey, -k);

    // income
    add(dateOf(key, 1), A.bank, 110000, 'NEFT CR-ACME TECHNOLOGIES-SALARY', 'Salary', 'NetBanking', { merchant: 'Acme Technologies', refNo: `SAL${key.replace('-', '')}` });
    if (Number(key.split('-')[1]) % 3 === 0) add(dateOf(key, 1), A.bank, 612, 'INT.PD 01-JAN TO 31-MAR', 'Interest', 'NetBanking', { merchant: 'Bank Interest' });

    // fixed outgoings
    upi(key, 2, 28000, 'RENT MR SHARMA', 'sharma@okaxis', 'Rent', A.bank, 'Rent - Mr Sharma');
    add(dateOf(key, 5), A.bank, -15000, 'ACH D- HDFC MUTUAL FUND SIP', 'Investments', 'Auto-Debit', { merchant: 'Mutual Fund SIP' });
    add(dateOf(key, 10), A.bank, -4850, 'ACH D- BAJAJ AUTO FINANCE EMI', 'EMI & Loans', 'Auto-Debit', { merchant: 'Two-wheeler EMI' });
    add(dateOf(key, 11), A.bank, -2350, 'ACH D- LIC OF INDIA PREMIUM', 'Insurance', 'Auto-Debit', { merchant: 'LIC Premium' });
    add(dateOf(key, 6), A.bank, -Math.round(between(1500, 2700)), 'BILLDESK BESCOM ELECTRICITY', 'Bills & Utilities', 'NetBanking', { merchant: 'Electricity' });
    add(dateOf(key, 7), A.bank, -1179, 'ACH D- AIRTEL BROADBAND', 'Bills & Utilities', 'Auto-Debit', { merchant: 'Airtel' });
    upi(key, 8, 749, 'JIO PREPAID RECHARGE', 'jio@ybl', 'Bills & Utilities');

    // own-account transfers (excluded from income / expense)
    add(dateOf(key, 4), A.bank, -3000, 'ATM CASH WDL HDFC ATM', 'Uncategorized', 'Cash', { isTransfer: true, merchant: 'ATM Withdrawal' });
    add(dateOf(key, 4), A.cash, 3000, 'CASH WITHDRAWN FROM ATM', 'Uncategorized', 'Cash', { isTransfer: true, merchant: 'ATM Withdrawal' });
    add(dateOf(key, 3), A.bank, -2000, 'UPI WALLET LOAD PHONEPE', 'Uncategorized', 'UPI', { isTransfer: true, merchant: 'Wallet top-up' });
    add(dateOf(key, 3), A.wallet, 2000, 'ADD MONEY FROM BANK', 'Uncategorized', 'UPI', { isTransfer: true, merchant: 'Wallet top-up' });

    // credit card bill for LAST month's spend (paid from the bank on the 5th)
    const prevKey = addMonthsKey(key, -1);
    const bill = ccSpend[prevKey] ?? 0;
    if (bill > 0 && dateOf(key, 5) <= today) {
      add(dateOf(key, 5), A.bank, -bill, 'CREDIT CARD BILL PAYMENT ICICI', 'Uncategorized', 'NetBanking', { isTransfer: true, merchant: 'Credit card bill' });
      add(dateOf(key, 5), A.card, bill, 'PAYMENT RECEIVED - THANK YOU', 'Uncategorized', 'NetBanking', { isTransfer: true, merchant: 'Credit card bill' });
    }

    // subscriptions on the card
    addCard(key, 3, 130, 'GOOGLE ONE STORAGE', 'Subscriptions');
    addCard(key, 12, 649, 'NETFLIX.COM', 'Subscriptions');
    addCard(key, 14, 119, 'SPOTIFY INDIA', 'Subscriptions');
    addCard(key, 18, 149, 'YOUTUBE PREMIUM GOOGLE', 'Subscriptions');
    if (k <= 3) addCard(key, 9, 1499, 'CULT.FIT MEMBERSHIP', 'Personal Care');

    // groceries
    for (let i = 0; i < int(6, 9); i++) {
      const store = pick([
        ['BIGBASKET', 'bigbasket@icici'],
        ['DMART AVENUE SUPERMARTS', 'dmart@okhdfc'],
        ['BLINKIT', 'blinkit@paytm'],
        ['ZEPTO MARKETPLACE', 'zepto@axl'],
        ['RELIANCE FRESH', 'relfresh@ybl'],
      ]);
      const amt = Math.round(between(220, 2900));
      if (rnd() < 0.3) addCard(key, int(1, 28), amt, `POS ${store[0]} BENGALURU`, 'Groceries');
      else upi(key, int(1, 28), amt, store[0], store[1], 'Groceries');
    }

    // eating out & delivery
    for (let i = 0; i < int(10, 15); i++) {
      const place = pick([
        ['ZOMATO ORDER', 'zomato@hdfcbank'],
        ['SWIGGY INSTAMART FOOD', 'swiggy@icici'],
        ['ZOMATO ORDER', 'zomato@hdfcbank'],
        ['STARBUCKS COFFEE', 'starbucks@ybl'],
        ['MCDONALDS', 'mcd@okaxis'],
        ['DOMINOS PIZZA', 'dominos@paytm'],
      ]);
      const amt = Math.round(between(160, 920));
      const day = int(1, 28);
      if (rnd() < 0.25) upi(key, day, amt, place[0], place[1], 'Food & Dining', A.wallet);
      else if (rnd() < 0.4) addCard(key, day, amt, `POS ${place[0]} BENGALURU`, 'Food & Dining');
      else upi(key, day, amt, place[0], place[1], 'Food & Dining');
    }

    // transport & fuel
    for (let i = 0; i < int(8, 12); i++) {
      const cab = pick([
        ['UBER INDIA SYSTEMS', 'uber@axl'],
        ['OLA CABS', 'ola@ybl'],
        ['RAPIDO BIKE TAXI', 'rapido@ybl'],
      ]);
      upi(key, int(1, 28), Math.round(between(85, 460)), cab[0], cab[1], 'Transport', rnd() < 0.3 ? A.wallet : A.bank);
    }
    addCard(key, 9, Math.round(between(1400, 2100)), 'POS INDIAN OIL PETROL PUMP', 'Fuel');
    addCard(key, 23, Math.round(between(1400, 2300)), 'POS BHARAT PETROLEUM FUEL', 'Fuel');

    // shopping (+ an occasional refund)
    for (let i = 0; i < int(2, 4); i++) {
      const shop = pick(['AMAZON PAY INDIA', 'FLIPKART INTERNET', 'MYNTRA DESIGNS', 'NYKAA E RETAIL']);
      addCard(key, int(1, 27), Math.round(between(600, 5600)), shop, 'Shopping');
    }
    if (rnd() < 0.5) addCard(key, int(14, 26), Math.round(between(500, 1800)), 'AMAZON REFUND CREDIT', 'Shopping', { isRefund: true, merchant: 'Amazon' });

    // health, fun, cash
    upi(key, int(5, 25), Math.round(between(200, 1500)), 'APOLLO PHARMACY', 'apollo@ybl', 'Healthcare');
    for (let i = 0; i < int(1, 2); i++) addCard(key, int(1, 28), Math.round(between(300, 900)), 'BOOKMYSHOW TICKETS', 'Entertainment');
    for (let i = 0; i < 4; i++) add(dateOf(key, int(1, 28)), A.cash, -Math.round(between(30, 220)), 'CASH - CHAI STALL / KIRANA', 'Food & Dining', 'Cash', { merchant: 'Chai & kirana (cash)' });

    if (k === 3) add(dateOf(key, 20), A.bank, 1240, 'DIVIDEND RELIANCE INDUSTRIES', 'Dividends', 'NetBanking', { merchant: 'Reliance Industries' });
  }

  const hashes = assignHashes(txs.map((t) => ({ date: t.date, amountPaise: t.amountPaise, merchant: t.merchant, accountId: t.accountId, refNo: t.refNo })), new Set());
  const transactions: Transaction[] = txs.map((t, i) => ({ ...t, hash: hashes[i].hash }));

  const lotDate = (monthsAgo: number) => `${addMonthsKey(curKey, -monthsAgo)}-15`;
  const holdings: Holding[] = [
    {
      id: `${SAMPLE_PREFIX}hold-nifty`,
      updatedAt: now,
      kind: 'ETF',
      symbol: 'NIFTYBEES',
      name: 'Nippon India Nifty 50 BeES',
      currentPaise: rp(278.4),
      lots: [
        { date: lotDate(22), units: 40, pricePaise: rp(232) },
        { date: lotDate(14), units: 30, pricePaise: rp(248.5) },
        { date: lotDate(6), units: 25, pricePaise: rp(262.1) },
      ],
    },
    {
      id: `${SAMPLE_PREFIX}hold-ppfas`,
      updatedAt: now,
      kind: 'Mutual Fund',
      symbol: 'PPFAS-FLEXI',
      name: 'Parag Parikh Flexi Cap (Direct, Growth)',
      currentPaise: rp(79.62),
      lots: [
        { date: lotDate(20), units: 120.5, pricePaise: rp(66.1) },
        { date: lotDate(10), units: 85.25, pricePaise: rp(74.3) },
      ],
    },
    {
      id: `${SAMPLE_PREFIX}hold-ril`,
      updatedAt: now,
      kind: 'Stock',
      symbol: 'RELIANCE',
      name: 'Reliance Industries',
      currentPaise: rp(1304.5),
      lots: [
        { date: lotDate(16), units: 15, pricePaise: rp(1180) },
        { date: lotDate(5), units: 10, pricePaise: rp(1265) },
      ],
    },
    {
      id: `${SAMPLE_PREFIX}hold-gold`,
      updatedAt: now,
      kind: 'ETF',
      symbol: 'GOLDBEES',
      name: 'Nippon India Gold BeES',
      currentPaise: rp(72.3),
      lots: [{ date: lotDate(12), units: 200, pricePaise: rp(56.7) }],
    },
  ];

  const epf: EpfEntry[] = [
    { id: `${SAMPLE_PREFIX}epf-open`, updatedAt: now, month: addMonthsKey(curKey, -13), employeePaise: rp(450000), employerPaise: rp(250000), pensionPaise: 0, interestPaise: 0 },
  ];
  for (let k = 12; k >= 1; k--) {
    const month = addMonthsKey(curKey, -k);
    epf.push({
      id: `${SAMPLE_PREFIX}epf-${month}`,
      updatedAt: now,
      month,
      employeePaise: rp(7200),
      employerPaise: rp(5950),
      pensionPaise: rp(1250),
      interestPaise: month.endsWith('-03') ? rp(41250) : 0,
    });
  }

  const budgetDefs: [string, number][] = [
    ['Groceries', 12000],
    ['Food & Dining', 9000],
    ['Transport', 4000],
    ['Fuel', 4000],
    ['Shopping', 8000],
    ['Bills & Utilities', 6500],
    ['Subscriptions', 1500],
    ['Entertainment', 2000],
    ['Healthcare', 2500],
  ];
  const budgets: Budget[] = budgetDefs.map(([category, rupees], i) => ({ id: `${SAMPLE_PREFIX}budget-${i}`, updatedAt: now, category, monthlyPaise: rp(rupees) }));

  const goalDate = (m: number) => `${addMonthsKey(curKey, m)}-28`;
  const goals: Goal[] = [
    { id: `${SAMPLE_PREFIX}goal-emergency`, updatedAt: now, name: 'Emergency fund', targetPaise: rp(300000), savedPaise: rp(145000), targetDate: goalDate(10) },
    { id: `${SAMPLE_PREFIX}goal-goa`, updatedAt: now, name: 'Goa trip', targetPaise: rp(60000), savedPaise: rp(22000), targetDate: goalDate(5) },
    { id: `${SAMPLE_PREFIX}goal-laptop`, updatedAt: now, name: 'New laptop', targetPaise: rp(90000), savedPaise: rp(30000), targetDate: goalDate(8) },
  ];

  const fy = fyStartYear(today);
  const taxBuckets: TaxBucket[] = [
    { id: `${SAMPLE_PREFIX}tax-80c`, updatedAt: now, name: 'Section 80C', capPaise: rp(150000) },
    { id: `${SAMPLE_PREFIX}tax-80d`, updatedAt: now, name: 'Section 80D (health insurance)', capPaise: rp(25000) },
    { id: `${SAMPLE_PREFIX}tax-nps`, updatedAt: now, name: 'NPS 80CCD(1B)', capPaise: rp(50000) },
  ];
  const taxEntries: TaxEntry[] = [];
  const te = (bucket: string, date: string, rupees: number, note: string) => {
    if (date <= today) taxEntries.push({ id: `${SAMPLE_PREFIX}taxe-${taxEntries.length + 1}`, updatedAt: now, bucketId: bucket, date, amountPaise: rp(rupees), note });
  };
  te(`${SAMPLE_PREFIX}tax-80c`, `${fy}-04-10`, 28200, 'LIC premium');
  for (let m = 4; m <= 12; m++) te(`${SAMPLE_PREFIX}tax-80c`, `${fy}-${pad2(m)}-05`, 5000, 'ELSS SIP');
  for (let m = 1; m <= 3; m++) te(`${SAMPLE_PREFIX}tax-80c`, `${fy + 1}-${pad2(m)}-05`, 5000, 'ELSS SIP');
  te(`${SAMPLE_PREFIX}tax-80d`, `${fy}-06-12`, 14500, 'Star Health premium');
  te(`${SAMPLE_PREFIX}tax-nps`, `${fy}-09-05`, 20000, 'NPS Tier-I contribution');

  return {
    app: 'finance-dashboard',
    version: 1,
    exportedAt: now,
    tables: {
      accounts,
      transactions,
      rules: [],
      budgets,
      goals,
      holdings,
      epf,
      taxBuckets,
      taxEntries,
    },
  };
}
