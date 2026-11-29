import { z } from 'zod';

export const SPENDING_CATEGORIES = [
  'Food',
  'Shopping',
  'Transport',
  'Bills & Utilities',
  'Entertainment',
  'Others',
] as const;

export const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Dividends',
  'Business',
  'Refund',
] as const;

export const ALL_TRANSACTION_CATEGORIES = [
  ...SPENDING_CATEGORIES,
  ...INCOME_CATEGORIES,
] as const;

export const createTransactionSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Please select a valid date (YYYY-MM-DD).'),
  description: z
    .string()
    .trim()
    .min(2, 'Description must be at least 2 characters.')
    .max(120, 'Description must be under 120 characters.'),
  merchant: z
    .string()
    .trim()
    .min(2, 'Merchant or payer name is required.')
    .max(80, 'Merchant name is too long.'),
  category: z
    .string()
    .trim()
    .min(2, 'Please choose or create a valid category.')
    .max(60, 'Category name is too long.'),
  amount: z
    .number({ error: 'Enter a valid numeric amount.' })
    .positive('Amount must be greater than ₹0.')
    .max(100_000_000, 'Amount exceeds single transaction limit.'),
  type: z.enum(['income', 'expense']),
  accountId: z.string().trim().min(1).optional(),
  accountName: z.string().trim().min(2, 'Select an account.'),
  workspace: z.enum(['personal', 'business']).default('personal'),
  notes: z.string().max(500).optional(),
  receiptName: z.string().trim().max(160).optional(),
  receiptUrl: z
    .string()
    .trim()
    .refine(
      (v) => !v || /^https?:\/\//i.test(v) || v.startsWith('/uploads/'),
      'Receipt URL must start with https://, http://, or /uploads/.'
    )
    .optional(),
});

export const createPersonalAccountSchema = z.object({
  name: z.string().trim().min(2, 'Account name must be at least 2 characters.').max(80),
  institution: z.string().trim().min(2, 'Bank or custodian name is required.').max(80),
  accountType: z.enum(['checking', 'savings', 'cash', 'credit', 'investment']),
  maskedNumber: z.string().trim().max(24).optional(),
  openingBalance: z
    .number({ error: 'Enter a valid opening balance.' })
    .min(0, 'Opening balance cannot be negative.')
    .max(500_000_000, 'Opening balance exceeds limit.'),
});

export const createPersonalCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters.').max(60),
  kind: z.enum(['income', 'expense']),
  colorHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Select a valid color.')
    .default('#8B5CF6'),
});

export const createPersonalBudgetSchema = z.object({
  category: z.string().trim().min(2, 'Select a category.').max(60),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Select a valid month (YYYY-MM).'),
  monthlyLimit: z
    .number({ error: 'Enter a monthly budget limit.' })
    .positive('Budget limit must be greater than ₹0.')
    .max(500_000_000),
  alertThresholdPct: z.number().int().min(10).max(100).default(80),
});

export const createPersonalAssetSchema = z.object({
  name: z.string().trim().min(2, 'Asset name is required.').max(100),
  subCategory: z.string().trim().min(2, 'Asset type is required.').max(60),
  value: z
    .number({ error: 'Enter a valid asset valuation.' })
    .min(0, 'Valuation cannot be negative.')
    .max(1_000_000_000),
  liquidity: z.enum(['High', 'Medium', 'Low']).default('Medium'),
  valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid valuation date.'),
  notes: z.string().max(400).optional(),
});

export const createPersonalLiabilitySchema = z.object({
  name: z.string().trim().min(2, 'Liability name is required.').max(100),
  subCategory: z.string().trim().min(2, 'Liability type is required.').max(60),
  principalAmount: z
    .number({ error: 'Enter original loan/principal amount.' })
    .positive('Principal amount must be greater than ₹0.')
    .max(1_000_000_000),
  outstandingAmount: z
    .number({ error: 'Enter current outstanding amount.' })
    .min(0, 'Outstanding amount cannot be negative.')
    .max(1_000_000_000),
  interestRate: z.number().min(0).max(100).optional(),
  lenderName: z.string().trim().max(80).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(400).optional(),
});

export const createPersonalBillSchema = z.object({
  title: z.string().trim().min(2, 'Bill title is required.').max(100),
  provider: z.string().trim().min(2, 'Provider / biller name is required.').max(80),
  category: z.enum(['Electricity', 'Internet', 'Rent', 'Credit Card', 'Insurance', 'Subscription', 'Other']),
  amount: z
    .number({ error: 'Enter a valid bill amount.' })
    .positive('Bill amount must be greater than ₹0.')
    .max(100_000_000),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid due date.'),
  recurrence: z.enum(['once', 'monthly', 'quarterly', 'yearly']).default('monthly'),
  autopay: z.boolean().default(false),
  notes: z.string().max(400).optional(),
});

export const createGoalSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Goal title must be at least 2 characters.')
    .max(64, 'Goal title must be under 64 characters.'),
  targetAmount: z
    .number({ error: 'Enter a target amount.' })
    .positive('Target amount must be greater than ₹0.')
    .max(500_000_000, 'Target amount is too large.'),
  currentAmount: z
    .number({ error: 'Enter current savings.' })
    .min(0, 'Current savings cannot be negative.'),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Please enter a valid target date.'),
  category: z.enum(['travel', 'tech', 'emergency', 'home', 'business']),
  monthlyContribution: z
    .number()
    .min(0, 'Monthly contribution cannot be negative.')
    .default(5000),
}).refine((data) => data.currentAmount <= data.targetAmount, {
  message: 'Current savings cannot exceed target amount.',
  path: ['currentAmount'],
});

export const contributeGoalSchema = z.object({
  goalId: z.string().min(1),
  amount: z
    .number({ error: 'Enter an amount to contribute.' })
    .positive('Contribution must be greater than ₹0.'),
  fromAccountId: z.string().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.'),
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  workspaceType: z.enum(['personal', 'business', 'both']),
});

export const BUSINESS_EXPENSE_CATEGORY_LIST = [
  'Salaries',
  'Marketing',
  'Utilities',
  'Purchases',
  'Others',
] as const;

export const BUSINESS_INCOME_CATEGORY_LIST = [
  'Client Revenue',
  'Subscription Revenue',
  'Consulting',
] as const;

export const createBusinessWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Company name must be at least 2 characters.')
    .max(80, 'Company name is too long.'),
  businessType: z
    .enum([
      'Private Limited',
      'LLP',
      'Sole Proprietorship',
      'Partnership',
      'Public Limited',
      'LLC / Corporation',
    ])
    .optional(),
  industry: z
    .string()
    .trim()
    .min(2, 'Industry is required.')
    .max(60, 'Industry name is too long.'),
  gstin: z.string().trim().max(24).optional(),
  address: z.string().trim().max(200).optional(),
  city: z.string().trim().max(60).optional(),
  country: z.string().trim().max(60).optional(),
  contactEmail: z.string().trim().email('Enter a valid contact email.').optional().or(z.literal('')),
  contactPhone: z.string().trim().max(32).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
  openingBalance: z
    .number({ error: 'Enter a valid opening cash balance.' })
    .min(0, 'Opening balance cannot be negative.')
    .max(500_000_000, 'Opening balance exceeds limit.'),
});

export const createBusinessTransactionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid date.'),
  description: z.string().trim().min(2, 'Description is required.').max(120),
  counterparty: z.string().trim().min(2, 'Client or vendor name is required.').max(80),
  category: z.string().trim().min(2, 'Select or enter a category.').max(60),
  amount: z.number({ error: 'Enter a valid amount.' }).positive('Amount must be greater than ₹0.'),
  type: z.enum(['income', 'expense']),
  accountName: z.string().trim().min(2, 'Select a business account.'),
  notes: z.string().max(500).optional(),
  receiptName: z.string().trim().max(160).optional(),
  receiptUrl: z
    .string()
    .trim()
    .refine(
      (v) => !v || /^https?:\/\//i.test(v) || v.startsWith('/uploads/') || /^data:(image\/|application\/pdf)/i.test(v),
      'Receipt URL must be an https:// link, /uploads/ path, or uploaded image/PDF.'
    )
    .optional(),
});

export const createInvoiceLineItemSchema = z.object({
  productId: z.string().optional(),
  description: z.string().trim().min(1, 'Line description is required.').max(160),
  quantity: z.number().positive('Qty must be > 0.'),
  unitPrice: z.number().min(0, 'Unit price cannot be negative.'),
  taxRatePct: z.number().min(0).max(100).default(18),
});

export const createInvoiceSchema = z.object({
  invoiceNumber: z.string().trim().min(3, 'Invoice number is required.').max(30),
  customerId: z.string().optional(),
  clientName: z.string().trim().min(2, 'Client name is required.').max(80),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid issue date.').optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid due date.'),
  discountTotal: z.number().min(0).default(0).optional(),
  notes: z.string().max(500).optional(),
  items: z.array(createInvoiceLineItemSchema).min(1).optional(),
  amount: z.number({ error: 'Enter an invoice amount.' }).positive('Amount must be greater than ₹0.').optional(),
});

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;
export type CreatePersonalAccountInput = z.infer<typeof createPersonalAccountSchema>;
export type CreatePersonalCategoryInput = z.infer<typeof createPersonalCategorySchema>;
export type CreatePersonalBudgetInput = z.infer<typeof createPersonalBudgetSchema>;
export type CreatePersonalAssetInput = z.infer<typeof createPersonalAssetSchema>;
export type CreatePersonalLiabilityInput = z.infer<typeof createPersonalLiabilitySchema>;
export type CreatePersonalBillInput = z.infer<typeof createPersonalBillSchema>;
export type CreateGoalInput = z.infer<typeof createGoalSchema>;
export type ContributeGoalInput = z.infer<typeof contributeGoalSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateBusinessWorkspaceInput = z.infer<typeof createBusinessWorkspaceSchema>;
export type CreateBusinessTransactionInput = z.infer<typeof createBusinessTransactionSchema>;
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

