import type { PayMode, Rule } from './types';

export const EXPENSE_CATEGORIES = [
  'Groceries',
  'Food & Dining',
  'Transport',
  'Fuel',
  'Shopping',
  'Bills & Utilities',
  'Rent',
  'EMI & Loans',
  'Insurance',
  'Healthcare',
  'Education',
  'Entertainment',
  'Subscriptions',
  'Travel',
  'Personal Care',
  'Gifts & Donations',
  'Taxes & Fees',
  'Investments',
  'Uncategorized',
] as const;

export const INCOME_CATEGORIES = ['Salary', 'Interest', 'Dividends', 'Other Income'] as const;
export const ALL_CATEGORIES: string[] = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

/** Money put into investments is saving, not spending. */
export const NON_SPEND_CATEGORIES = new Set<string>(['Investments']);

/** Essentials used to compute "months of core expenses" (emergency runway). */
export const CORE_CATEGORIES = new Set<string>([
  'Groceries',
  'Rent',
  'Bills & Utilities',
  'EMI & Loans',
  'Insurance',
  'Healthcare',
  'Transport',
  'Fuel',
  'Education',
]);

/** Words people type -> real category (used by the Q&A agent). */
export const CATEGORY_SYNONYMS: Record<string, string> = {
  food: 'Food & Dining',
  dining: 'Food & Dining',
  restaurant: 'Food & Dining',
  restaurants: 'Food & Dining',
  eating: 'Food & Dining',
  delivery: 'Food & Dining',
  lunch: 'Food & Dining',
  dinner: 'Food & Dining',
  grocery: 'Groceries',
  groceries: 'Groceries',
  vegetables: 'Groceries',
  transport: 'Transport',
  commute: 'Transport',
  cab: 'Transport',
  cabs: 'Transport',
  taxi: 'Transport',
  fuel: 'Fuel',
  petrol: 'Fuel',
  diesel: 'Fuel',
  shopping: 'Shopping',
  clothes: 'Shopping',
  bills: 'Bills & Utilities',
  utilities: 'Bills & Utilities',
  electricity: 'Bills & Utilities',
  recharge: 'Bills & Utilities',
  rent: 'Rent',
  emi: 'EMI & Loans',
  loan: 'EMI & Loans',
  loans: 'EMI & Loans',
  insurance: 'Insurance',
  health: 'Healthcare',
  healthcare: 'Healthcare',
  medical: 'Healthcare',
  medicine: 'Healthcare',
  medicines: 'Healthcare',
  education: 'Education',
  courses: 'Education',
  entertainment: 'Entertainment',
  movies: 'Entertainment',
  subscriptions: 'Subscriptions',
  subscription: 'Subscriptions',
  travel: 'Travel',
  trips: 'Travel',
  flights: 'Travel',
  hotel: 'Travel',
  salary: 'Salary',
  interest: 'Interest',
  dividend: 'Dividends',
  dividends: 'Dividends',
  investment: 'Investments',
  investments: 'Investments',
  sip: 'Investments',
  gifts: 'Gifts & Donations',
  donations: 'Gifts & Donations',
  tax: 'Taxes & Fees',
  fees: 'Taxes & Fees',
  charges: 'Taxes & Fees',
};

/** Recognisable brands -> clean display name. First match wins. */
const KNOWN_MERCHANTS: [RegExp, string][] = [
  [/zomato/i, 'Zomato'],
  [/swiggy/i, 'Swiggy'],
  [/blinkit|grofers/i, 'Blinkit'],
  [/zepto/i, 'Zepto'],
  [/bigbasket|bb ?daily/i, 'BigBasket'],
  [/d ?mart|avenue supermarts/i, 'DMart'],
  [/amazon pay|amzn|amazon/i, 'Amazon'],
  [/flipkart/i, 'Flipkart'],
  [/myntra/i, 'Myntra'],
  [/nykaa/i, 'Nykaa'],
  [/uber/i, 'Uber'],
  [/\bola\b|olacabs|ola money/i, 'Ola'],
  [/rapido/i, 'Rapido'],
  [/irctc/i, 'IRCTC'],
  [/makemytrip|\bmmt\b/i, 'MakeMyTrip'],
  [/indigo/i, 'IndiGo'],
  [/netflix/i, 'Netflix'],
  [/spotify/i, 'Spotify'],
  [/hotstar|disney/i, 'Hotstar'],
  [/prime video|amazon prime/i, 'Amazon Prime'],
  [/youtube|google ?play|google one/i, 'Google'],
  [/apple\.com|itunes|apple services/i, 'Apple'],
  [/jio ?fiber|reliance jio|\bjio\b/i, 'Jio'],
  [/airtel/i, 'Airtel'],
  [/vodafone|\bvi\b prepaid|vi postpaid/i, 'Vi'],
  [/bescom|mseb|msedcl|tata power|adani electricity|electricity|torrent power/i, 'Electricity'],
  [/indian oil|iocl|bharat petroleum|bpcl|hp ?petrol|hpcl|shell/i, 'Fuel Station'],
  [/apollo/i, 'Apollo'],
  [/pharmeasy|1mg|tata 1mg|netmeds/i, 'Online Pharmacy'],
  [/practo/i, 'Practo'],
  [/\blic\b|hdfc life|sbi life|icici pru/i, 'Life Insurance'],
  [/starbucks/i, 'Starbucks'],
  [/mcdonald/i, "McDonald's"],
  [/domino/i, "Domino's"],
  [/kfc/i, 'KFC'],
  [/bookmyshow/i, 'BookMyShow'],
  [/cult\.?fit|curefit/i, 'Cult.fit'],
  [/paytm/i, 'Paytm'],
  [/phonepe/i, 'PhonePe'],
  [/zerodha|groww|upstox|coin by zerodha/i, 'Broker'],
  [/reliance (fresh|smart|retail)/i, 'Reliance Retail'],
  [/more retail|more supermarket/i, 'More Retail'],
];

const STOP_TOKENS = new Set([
  'UPI', 'IMPS', 'NEFT', 'RTGS', 'POS', 'ATM', 'ECOM', 'PUR', 'DR', 'CR', 'PAYMENT', 'PAYMENTS', 'TO', 'FROM',
  'TRANSFER', 'TRF', 'NACH', 'ACH', 'ECS', 'MANDATE', 'AUTOPAY', 'BILLPAY', 'BILLDESK', 'PAYTM', 'GPAY', 'PHONEPE',
  'HDFC', 'ICIC', 'ICICI', 'SBIN', 'SBI', 'UTIB', 'AXIS', 'YESB', 'KKBK', 'KOTAK', 'PUNB', 'BARB', 'CNRB', 'IDFB',
  'BANK', 'OKAXIS', 'OKHDFCBANK', 'OKICICI', 'OKSBI', 'YBL', 'IBL', 'AXL', 'PTYBL', 'PAYTMQR', 'REF', 'NO', 'TXN',
  'PAID', 'VIA', 'THROUGH', 'ON', 'PVT', 'LTD', 'LIMITED', 'INDIA', 'THE', 'FOR', 'AND', 'WITH', 'CARD', 'DEBIT',
  'CREDIT', 'PURCHASE', 'INTERNATIONAL', 'DOMESTIC', 'MOB', 'MOBILE', 'BANKING', 'NETBANKING', 'ONLINE',
]);

const toTitle = (s: string) =>
  s
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');

/**
 * Turn a messy bank narration ("UPI/402312345678/ZOMATO ORDER/zomato@hdfcbank/HDFC") into a clean
 * merchant name ("Zomato"). Falls back to the first meaningful words of the narration.
 */
export function normalizeMerchant(description: string): string {
  const raw = (description || '').trim();
  if (!raw) return 'Unknown';
  for (const [re, name] of KNOWN_MERCHANTS) if (re.test(raw)) return name;

  const parts = raw
    .toUpperCase()
    .split(/[\/|\\]|\s-\s|-(?=[A-Z])|\*|:/)
    .map((p) => p.replace(/[^A-Z0-9&.@ ]+/g, ' ').trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('@')) continue;
    if (/^\d+$/.test(part.replace(/\s/g, ''))) continue;
    const words = part
      .split(/\s+/)
      .filter((w) => !STOP_TOKENS.has(w) && !/^\d{4,}$/.test(w) && w.length > 1 && !w.includes('@'));
    if (words.length === 0) continue;
    return toTitle(words.slice(0, 3).join(' '));
  }
  const fallback = raw.replace(/\d{5,}/g, ' ').replace(/[^A-Za-z& ]+/g, ' ').trim();
  return fallback ? toTitle(fallback.split(/\s+/).slice(0, 3).join(' ')) : 'Unknown';
}

/** A starter set of auto-categorisation rules. Users can edit/add their own in Settings. */
export const DEFAULT_RULES: { pattern: string; category: string }[] = [
  { pattern: 'zomato', category: 'Food & Dining' },
  { pattern: 'swiggy', category: 'Food & Dining' },
  { pattern: 'starbucks', category: 'Food & Dining' },
  { pattern: 'mcdonald', category: 'Food & Dining' },
  { pattern: 'domino', category: 'Food & Dining' },
  { pattern: 'kfc', category: 'Food & Dining' },
  { pattern: 'restaurant', category: 'Food & Dining' },
  { pattern: 'cafe', category: 'Food & Dining' },
  { pattern: 'dine', category: 'Food & Dining' },
  { pattern: 'bakery', category: 'Food & Dining' },
  { pattern: 'blinkit', category: 'Groceries' },
  { pattern: 'zepto', category: 'Groceries' },
  { pattern: 'bigbasket', category: 'Groceries' },
  { pattern: 'dmart', category: 'Groceries' },
  { pattern: 'reliance fresh', category: 'Groceries' },
  { pattern: 'more retail', category: 'Groceries' },
  { pattern: 'supermarket', category: 'Groceries' },
  { pattern: 'kirana', category: 'Groceries' },
  { pattern: 'uber', category: 'Transport' },
  { pattern: 'ola', category: 'Transport' },
  { pattern: 'rapido', category: 'Transport' },
  { pattern: 'metro', category: 'Transport' },
  { pattern: 'fastag', category: 'Transport' },
  { pattern: 'parking', category: 'Transport' },
  { pattern: 'petrol', category: 'Fuel' },
  { pattern: 'fuel', category: 'Fuel' },
  { pattern: 'indian oil', category: 'Fuel' },
  { pattern: 'bpcl', category: 'Fuel' },
  { pattern: 'hpcl', category: 'Fuel' },
  { pattern: 'amazon', category: 'Shopping' },
  { pattern: 'flipkart', category: 'Shopping' },
  { pattern: 'myntra', category: 'Shopping' },
  { pattern: 'nykaa', category: 'Shopping' },
  { pattern: 'ajio', category: 'Shopping' },
  { pattern: 'electricity', category: 'Bills & Utilities' },
  { pattern: 'bescom', category: 'Bills & Utilities' },
  { pattern: 'tata power', category: 'Bills & Utilities' },
  { pattern: 'jio', category: 'Bills & Utilities' },
  { pattern: 'airtel', category: 'Bills & Utilities' },
  { pattern: 'recharge', category: 'Bills & Utilities' },
  { pattern: 'broadband', category: 'Bills & Utilities' },
  { pattern: 'gas', category: 'Bills & Utilities' },
  { pattern: 'water bill', category: 'Bills & Utilities' },
  { pattern: 'rent', category: 'Rent' },
  { pattern: 'emi', category: 'EMI & Loans' },
  { pattern: 'loan', category: 'EMI & Loans' },
  { pattern: 'lic', category: 'Insurance' },
  { pattern: 'insurance', category: 'Insurance' },
  { pattern: 'hdfc life', category: 'Insurance' },
  { pattern: 'star health', category: 'Insurance' },
  { pattern: 'apollo', category: 'Healthcare' },
  { pattern: 'pharmeasy', category: 'Healthcare' },
  { pattern: '1mg', category: 'Healthcare' },
  { pattern: 'pharmacy', category: 'Healthcare' },
  { pattern: 'hospital', category: 'Healthcare' },
  { pattern: 'clinic', category: 'Healthcare' },
  { pattern: 'practo', category: 'Healthcare' },
  { pattern: 'udemy', category: 'Education', },
  { pattern: 'coursera', category: 'Education' },
  { pattern: 'school', category: 'Education' },
  { pattern: 'tuition', category: 'Education' },
  { pattern: 'bookmyshow', category: 'Entertainment' },
  { pattern: 'pvr', category: 'Entertainment' },
  { pattern: 'inox', category: 'Entertainment' },
  { pattern: 'netflix', category: 'Subscriptions' },
  { pattern: 'spotify', category: 'Subscriptions' },
  { pattern: 'hotstar', category: 'Subscriptions' },
  { pattern: 'prime video', category: 'Subscriptions' },
  { pattern: 'youtube', category: 'Subscriptions' },
  { pattern: 'google one', category: 'Subscriptions' },
  { pattern: 'icloud', category: 'Subscriptions' },
  { pattern: 'irctc', category: 'Travel' },
  { pattern: 'makemytrip', category: 'Travel' },
  { pattern: 'indigo', category: 'Travel' },
  { pattern: 'airlines', category: 'Travel' },
  { pattern: 'hotel', category: 'Travel' },
  { pattern: 'oyo', category: 'Travel' },
  { pattern: 'salon', category: 'Personal Care' },
  { pattern: 'cult.fit', category: 'Personal Care' },
  { pattern: 'gym', category: 'Personal Care' },
  { pattern: 'donation', category: 'Gifts & Donations' },
  { pattern: 'gst', category: 'Taxes & Fees' },
  { pattern: 'bank charges', category: 'Taxes & Fees' },
  { pattern: 'annual fee', category: 'Taxes & Fees' },
  { pattern: 'late fee', category: 'Taxes & Fees' },
  { pattern: 'sip', category: 'Investments' },
  { pattern: 'mutual fund', category: 'Investments' },
  { pattern: 'zerodha', category: 'Investments' },
  { pattern: 'groww', category: 'Investments' },
  { pattern: 'nps', category: 'Investments' },
  { pattern: 'salary', category: 'Salary' },
  { pattern: 'sal credit', category: 'Salary' },
  { pattern: 'interest', category: 'Interest' },
  { pattern: 'int.pd', category: 'Interest' },
  { pattern: 'dividend', category: 'Dividends' },
];

export function defaultRuleRows(): Rule[] {
  return DEFAULT_RULES.map((r, i) => ({
    id: `rule-default-${i}`,
    pattern: r.pattern,
    isRegex: false,
    category: r.category,
    priority: 100 + i,
    updatedAt: 0,
  }));
}

/** Evaluate rules (lowest priority number first). Returns the first matching category or null. */
export function matchRules(text: string, rules: Pick<Rule, 'pattern' | 'isRegex' | 'category' | 'priority' | 'deleted'>[]): string | null {
  const hay = text.toLowerCase();
  const sorted = [...rules].filter((r) => !r.deleted).sort((a, b) => a.priority - b.priority);
  for (const r of sorted) {
    try {
      if (r.isRegex) {
        if (new RegExp(r.pattern, 'i').test(text)) return r.category;
      } else if (r.pattern && hay.includes(r.pattern.toLowerCase())) {
        return r.category;
      }
    } catch {
      /* invalid regex typed by the user - ignore that rule */
    }
  }
  return null;
}

export function categorize(
  description: string,
  merchant: string,
  isCredit: boolean,
  rules: Pick<Rule, 'pattern' | 'isRegex' | 'category' | 'priority' | 'deleted'>[]
): string {
  const found = matchRules(`${merchant} ${description}`, rules);
  if (found) return found;
  return isCredit ? 'Other Income' : 'Uncategorized';
}

/** Does this narration look like a move between the user's OWN accounts? */
export function guessTransfer(description: string): boolean {
  return /credit card (bill|payment|pmt)|cc payment|cc bill|ccpay|card payment|self transfer|own account|to self|wallet (load|topup|top-up)|add(ed)? money|paytm wallet|fund transfer to own|neft cr.*self|autopay.*card|repayment/i.test(
    description
  );
}

export function guessMode(description: string, accountIsCard = false): PayMode {
  const d = description.toUpperCase();
  if (/\bUPI\b|GPAY|PHONEPE|PAYTM|BHIM/.test(d)) return 'UPI';
  if (/\bNACH\b|\bACH\b|\bECS\b|AUTOPAY|MANDATE|AUTO[- ]?DEBIT|\bSI\b/.test(d)) return 'Auto-Debit';
  if (/\bATM\b|CASH WDL|CASH WITHDRAWAL|NFS/.test(d)) return 'Cash';
  if (/\bNEFT\b|\bIMPS\b|\bRTGS\b|NET ?BANKING|\bIB\b/.test(d)) return 'NetBanking';
  if (accountIsCard) return 'Credit Card';
  if (/\bPOS\b|DEBIT CARD|\bECOM\b/.test(d)) return 'Debit Card';
  return 'NetBanking';
}
