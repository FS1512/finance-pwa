/** All money is stored as INTEGER PAISE (1 rupee = 100 paise). Never floats. */

export type AccountType = 'bank' | 'wallet' | 'credit_card' | 'cash';
export type PayMode = 'UPI' | 'Credit Card' | 'Debit Card' | 'Cash' | 'NetBanking' | 'Auto-Debit';
export const PAY_MODES: PayMode[] = ['UPI', 'Credit Card', 'Debit Card', 'Cash', 'NetBanking', 'Auto-Debit'];
export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: 'bank', label: 'Bank account' },
  { value: 'wallet', label: 'UPI / Wallet' },
  { value: 'credit_card', label: 'Credit card' },
  { value: 'cash', label: 'Cash' },
];

export interface Base {
  id: string;
  updatedAt: number;
  /** soft-delete tombstone so deletions also sync across devices */
  deleted?: boolean;
}

export interface Account extends Base {
  name: string;
  type: AccountType;
  /** opening balance in paise; for credit cards a NEGATIVE number means money owed */
  openingPaise: number;
  creditLimitPaise?: number;
  /** day of month the statement is generated (1-28) */
  billingDay?: number;
  /** day of month the payment is due (1-28) */
  dueDay?: number;
}

export interface Split {
  category: string;
  /** positive paise */
  amountPaise: number;
}

export interface Transaction extends Base {
  /** ISO date YYYY-MM-DD */
  date: string;
  /** SIGNED paise: expenses negative, credits positive */
  amountPaise: number;
  accountId: string;
  merchant: string;
  description: string;
  category: string;
  mode: PayMode;
  tags: string[];
  /** own-account transfer (bank -> card bill, bank -> wallet...). Excluded from income/expense by default */
  isTransfer: boolean;
  /** refund / cashback credit: reduces category spend instead of counting as income */
  isRefund: boolean;
  refNo: string;
  hash: string;
  splits?: Split[];
  note?: string;
}

export interface Rule extends Base {
  /** case-insensitive substring, or a regular expression when isRegex */
  pattern: string;
  isRegex: boolean;
  category: string;
  priority: number;
}

export interface Budget extends Base {
  category: string;
  monthlyPaise: number;
}

export interface Goal extends Base {
  name: string;
  targetPaise: number;
  savedPaise: number;
  /** ISO date */
  targetDate: string;
}

export interface Lot {
  /** ISO date of purchase */
  date: string;
  units: number;
  pricePaise: number;
}

export type HoldingKind = 'ETF' | 'Stock' | 'Mutual Fund';
export interface Holding extends Base {
  kind: HoldingKind;
  symbol: string;
  name: string;
  /** current price per unit in paise (typed in manually) */
  currentPaise: number;
  lots: Lot[];
  priceUpdated?: string;
}

export interface EpfEntry extends Base {
  /** YYYY-MM */
  month: string;
  employeePaise: number;
  employerPaise: number;
  pensionPaise: number;
  interestPaise: number;
}

export interface TaxBucket extends Base {
  name: string;
  /** annual cap in paise */
  capPaise: number;
}

export interface TaxEntry extends Base {
  bucketId: string;
  date: string;
  amountPaise: number;
  note: string;
}

export const TABLE_NAMES = [
  'accounts',
  'transactions',
  'rules',
  'budgets',
  'goals',
  'holdings',
  'epf',
  'taxBuckets',
  'taxEntries',
] as const;
export type TableName = (typeof TABLE_NAMES)[number];

export interface TableMap {
  accounts: Account;
  transactions: Transaction;
  rules: Rule;
  budgets: Budget;
  goals: Goal;
  holdings: Holding;
  epf: EpfEntry;
  taxBuckets: TaxBucket;
  taxEntries: TaxEntry;
}

export interface Data {
  accounts: Account[];
  transactions: Transaction[];
  rules: Rule[];
  budgets: Budget[];
  goals: Goal[];
  holdings: Holding[];
  epf: EpfEntry[];
  taxBuckets: TaxBucket[];
  taxEntries: TaxEntry[];
}

export interface Snapshot {
  app: 'finance-dashboard';
  version: 1;
  exportedAt: number;
  tables: { [K in TableName]: TableMap[K][] };
}

export const emptyData = (): Data => ({
  accounts: [],
  transactions: [],
  rules: [],
  budgets: [],
  goals: [],
  holdings: [],
  epf: [],
  taxBuckets: [],
  taxEntries: [],
});
