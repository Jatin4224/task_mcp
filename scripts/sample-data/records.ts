/**
 * Fictional customers and invoices (DECISIONS Q21, Q22, Q33, Q34).
 *
 * Built deterministically (seeded random numbers), so re-running the generator always gives
 * the same files. The overdue picture on the demo date is set explicitly, not left to chance:
 * - 5 customers are more than 30 days overdue, with one clear top customer.
 * - 3 customers are 1–30 days overdue.
 * - Invoices that aren't due yet on the demo date are unpaid.
 * - Every other invoice is paid.
 */
import { addDays } from '../../src/lib/dates.js';

export const DEMO_AS_OF = '2026-12-14';

export interface Customer {
  name: string;
  city: string;
  /** Rupees. */
  creditLimit: number;
  salesperson: string;
  creditDays: 30 | 45;
}

export interface Invoice {
  invoiceNo: string;
  customer: string;
  date: string;
  /** Integer paise, so totals are exact. */
  amountPaise: number;
  dueDate: string;
  paid: boolean;
}

const RAVI = 'Ravi Meena';
const POOJA = 'Pooja Saini';
const AMIT = 'Amit Choudhary';
const NEHA = 'Neha Gupta';

export const CUSTOMERS: Customer[] = [
  {
    name: 'Shree Ganesh Constructions',
    city: 'Jaipur',
    creditLimit: 800000,
    salesperson: RAVI,
    creditDays: 45,
  },
  {
    name: 'Pink City Builders',
    city: 'Jaipur',
    creditLimit: 500000,
    salesperson: RAVI,
    creditDays: 30,
  },
  {
    name: 'Aravali Infra Projects',
    city: 'Jaipur',
    creditLimit: 1000000,
    salesperson: RAVI,
    creditDays: 45,
  },
  {
    name: 'Vinayak Developers',
    city: 'Jaipur',
    creditLimit: 600000,
    salesperson: RAVI,
    creditDays: 30,
  },
  {
    name: 'Royal Rajasthan Contractors',
    city: 'Jaipur',
    creditLimit: 400000,
    salesperson: RAVI,
    creditDays: 30,
  },
  {
    name: 'Mahalaxmi Hardware and Tiles',
    city: 'Jaipur',
    creditLimit: 250000,
    salesperson: POOJA,
    creditDays: 30,
  },
  {
    name: 'Om Sai Building Materials',
    city: 'Jaipur',
    creditLimit: 300000,
    salesperson: POOJA,
    creditDays: 30,
  },
  {
    name: 'Jain Tiles Gallery',
    city: 'Jaipur',
    creditLimit: 200000,
    salesperson: POOJA,
    creditDays: 30,
  },
  {
    name: 'Anasagar Constructions',
    city: 'Ajmer',
    creditLimit: 350000,
    salesperson: AMIT,
    creditDays: 30,
  },
  {
    name: 'Pushkar Build Mart',
    city: 'Ajmer',
    creditLimit: 150000,
    salesperson: AMIT,
    creditDays: 30,
  },
  {
    name: 'Kishangarh Marble and Tiles',
    city: 'Ajmer',
    creditLimit: 300000,
    salesperson: AMIT,
    creditDays: 45,
  },
  {
    name: 'Chambal Infrastructure',
    city: 'Kota',
    creditLimit: 700000,
    salesperson: POOJA,
    creditDays: 30,
  },
  {
    name: 'Kota Stone and Tiles Depot',
    city: 'Kota',
    creditLimit: 200000,
    salesperson: POOJA,
    creditDays: 30,
  },
  {
    name: 'Hadoti Builders',
    city: 'Kota',
    creditLimit: 400000,
    salesperson: POOJA,
    creditDays: 45,
  },
  {
    name: 'Lake City Constructions',
    city: 'Udaipur',
    creditLimit: 500000,
    salesperson: AMIT,
    creditDays: 45,
  },
  {
    name: 'Mewar Hardware Mart',
    city: 'Udaipur',
    creditLimit: 150000,
    salesperson: AMIT,
    creditDays: 30,
  },
  {
    name: 'Fateh Builders',
    city: 'Udaipur',
    creditLimit: 350000,
    salesperson: AMIT,
    creditDays: 30,
  },
  {
    name: 'Cyber City Interiors',
    city: 'Gurugram',
    creditLimit: 300000,
    salesperson: NEHA,
    creditDays: 30,
  },
  {
    name: 'Sohna Road Projects',
    city: 'Gurugram',
    creditLimit: 900000,
    salesperson: NEHA,
    creditDays: 45,
  },
  {
    name: 'Gurgaon Tile House',
    city: 'Gurugram',
    creditLimit: 250000,
    salesperson: NEHA,
    creditDays: 30,
  },
  {
    name: 'Capital Build Solutions',
    city: 'Delhi',
    creditLimit: 750000,
    salesperson: NEHA,
    creditDays: 30,
  },
  {
    name: 'Karol Bagh Sanitary and Tiles',
    city: 'Delhi',
    creditLimit: 200000,
    salesperson: NEHA,
    creditDays: 30,
  },
  {
    name: 'Dwarka Constructions',
    city: 'Delhi',
    creditLimit: 600000,
    salesperson: NEHA,
    creditDays: 30,
  },
  {
    name: 'Yamuna Infra Works',
    city: 'Delhi',
    creditLimit: 850000,
    salesperson: NEHA,
    creditDays: 45,
  },
  {
    name: 'Rohini Home Builders',
    city: 'Delhi',
    creditLimit: 300000,
    salesperson: NEHA,
    creditDays: 30,
  },
];

/** Unpaid invoices that are more than 30 days overdue on the demo date: [customer, date, rupees]. */
const SERIOUSLY_OVERDUE: [string, string, number][] = [
  ['Shree Ganesh Constructions', '2026-07-10', 148250],
  ['Shree Ganesh Constructions', '2026-08-21', 136600],
  ['Shree Ganesh Constructions', '2026-09-18', 127500],
  ['Capital Build Solutions', '2026-08-25', 98400],
  ['Capital Build Solutions', '2026-09-30', 88000],
  ['Chambal Infrastructure', '2026-07-28', 72250.5],
  ['Chambal Infrastructure', '2026-10-05', 52500],
  ['Lake City Constructions', '2026-09-01', 98200],
  ['Pushkar Build Mart', '2026-10-08', 42600],
];

/** Unpaid invoices that are 1–30 days overdue on the demo date. */
const RECENTLY_OVERDUE: [string, string, number][] = [
  ['Pink City Builders', '2026-10-28', 64300],
  ['Cyber City Interiors', '2026-11-03', 38750],
  ['Jain Tiles Gallery', '2026-10-20', 21480.5],
];

/** Mulberry32: a tiny seeded random number generator, so output is identical on every run. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const YEAR_START = '2026-01-05';
const LAST_INVOICE_DATE = '2026-12-10';

function customerByName(name: string): Customer {
  const customer = CUSTOMERS.find((c) => c.name === name);
  if (!customer) throw new Error(`Unknown customer in sample data: ${name}`);
  return customer;
}

/** Builds every invoice, numbered in date order (INV-2026-0001 ...). */
export function buildInvoices(): Invoice[] {
  const random = seededRandom(2026);
  const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const yearDays = 339; // 2026-01-05 .. 2026-12-10

  type Draft = Omit<Invoice, 'invoiceNo'>;
  const drafts: Draft[] = [];

  // Routine orders: 4–7 per customer across the year. Paid, unless not yet due on the demo date.
  for (const customer of CUSTOMERS) {
    const count = between(4, 7);
    for (let i = 0; i < count; i++) {
      const date = addDays(YEAR_START, between(0, yearDays));
      const dueDate = addDays(date, customer.creditDays);
      // Rs. 8,000 – 2,40,000 in steps of Rs. 10; about 1 in 6 ends in 50 paise.
      const rupees = between(800, 24000) * 10;
      const paise = random() < 0.17 ? 50 : 0;
      drafts.push({
        customer: customer.name,
        date,
        amountPaise: rupees * 100 + paise,
        dueDate,
        paid: dueDate < DEMO_AS_OF,
      });
    }
  }

  // The fixed overdue picture.
  for (const [name, date, rupees] of [...SERIOUSLY_OVERDUE, ...RECENTLY_OVERDUE]) {
    const customer = customerByName(name);
    drafts.push({
      customer: name,
      date,
      amountPaise: Math.round(rupees * 100),
      dueDate: addDays(date, customer.creditDays),
      paid: false,
    });
  }

  for (const draft of drafts) {
    if (draft.date > LAST_INVOICE_DATE) throw new Error(`Invoice dated after ${LAST_INVOICE_DATE}`);
  }

  drafts.sort((a, b) => a.date.localeCompare(b.date) || a.customer.localeCompare(b.customer));
  return drafts.map((draft, index) => ({
    invoiceNo: `INV-2026-${String(index + 1).padStart(4, '0')}`,
    ...draft,
  }));
}

function rupeesText(paise: number): string {
  return (paise / 100).toFixed(2);
}

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function customersCsv(customers: Customer[]): string {
  const lines = ['name,city,credit_limit,salesperson,credit_days'];
  for (const c of customers) {
    lines.push(
      [c.name, c.city, String(c.creditLimit), c.salesperson, String(c.creditDays)]
        .map(csvField)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function invoicesCsv(invoices: Invoice[]): string {
  const lines = ['invoice_no,customer,date,amount,due_date,paid'];
  for (const inv of invoices) {
    lines.push(
      [
        inv.invoiceNo,
        inv.customer,
        inv.date,
        rupeesText(inv.amountPaise),
        inv.dueDate,
        inv.paid ? 'yes' : 'no',
      ]
        .map(csvField)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
