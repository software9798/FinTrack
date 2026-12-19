import { z } from 'zod';
import { isSafeStorageUrl } from '../utils/security';

const positiveIdString = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^[1-9]\d{0,19}$/.test(val), 'Must be a valid positive integer ID.');

const isoDateString = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a valid ISO date string.');

const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO 4217 code (e.g., INR, USD).')
  .default('INR');

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password cannot exceed 128 characters.')
  .refine(
    (pw) => /[A-Za-z]/.test(pw) && /\d/.test(pw),
    'Password must include at least one letter and one number.'
  );

const positiveMoney = z
  .number({ error: 'Amount must be a finite number.' })
  .finite('Amount must be a finite number.')
  .positive('Amount must be greater than zero.')
  .max(999_999_999_999.9999, 'Amount exceeds DECIMAL(19,4) limit.');

const nonNegativeMoney = z
  .number({ error: 'Amount must be a finite number.' })
  .finite('Amount must be a finite number.')
  .min(0, 'Amount cannot be negative.')
  .max(999_999_999_999.9999, 'Amount exceeds DECIMAL(19,4) limit.');

// ============================================================================
// 1. AUTH & USERS
// ============================================================================

export const registerApiSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(191).toLowerCase(),
  password: strongPasswordSchema,
  preferredCurrency: currencyCodeSchema.optional(),
  createBusiness: z
    .object({
      legalName: z.string().trim().min(2).max(160),
      displayName: z.string().trim().min(2).max(120),
      industry: z.string().trim().min(2).max(80),
      taxId: z.string().trim().max(64).optional(),
    })
    .optional(),
});

export const loginApiSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(191).toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(255),
  newPassword: strongPasswordSchema,
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(255),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: strongPasswordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
  });

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120).optional(),
  phone: z
    .string()
    .trim()
    .max(32, 'Phone number is too long.')
    .refine(
      (v) => v === '' || /^[+()\d\s-]{6,32}$/.test(v),
      'Phone number may only contain digits, spaces, +, -, and parentheses.'
    )
    .optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  preferredCurrency: currencyCodeSchema.optional(),
  language: z.enum(['en-IN', 'en-US', 'en-GB', 'hi-IN']).optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']).optional(),
  numberFormat: z.enum(['en-IN', 'en-US', 'de-DE']).optional(),
  firstDayOfWeek: z.number().int().min(0).max(6).optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
  themePreference: z.enum(['dark', 'light', 'system']).optional(),
  idleTimeoutMinutes: z
    .number()
    .int()
    .refine((v) => [15, 30, 60, 120].includes(v), 'Idle timeout must be 15, 30, 60, or 120 minutes.')
    .optional(),
  loginAlertsEnabled: z.boolean().optional(),
  aiContextEnabled: z.boolean().optional(),
  notificationPrivacyMode: z.boolean().optional(),
  avatarUrl: z
    .string()
    .trim()
    .refine(isSafeStorageUrl, 'Avatar URL must use http/https or /uploads/.')
    .nullable()
    .optional(),
});

export const twoFactorSetupStartSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
  })
  .strict();

export const twoFactorCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
  })
  .strict();

export const twoFactorVerifyLoginSchema = z
  .object({
    challengeToken: z.string().trim().min(16).max(512),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter a valid 6-digit authenticator code.')
      .optional(),
    recoveryCode: z.string().trim().min(6).max(24).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.code || d.recoveryCode), {
    message: 'Enter a 6-digit authenticator code or a one-time recovery code.',
  });

export const twoFactorDisableSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter a valid 6-digit authenticator code.')
      .optional(),
    recoveryCode: z.string().trim().min(6).max(24).optional(),
  })
  .strict()
  .refine((d) => Boolean(d.code || d.recoveryCode), {
    message: 'Provide a current 6-digit authenticator code or recovery code to disable 2FA.',
  });

export const requestEmailChangeSchema = z
  .object({
    newEmail: z.string().trim().email('Enter a valid email address.').max(191),
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
  })
  .strict();

export const accountDeletionSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    confirmation: z
      .string()
      .trim()
      .refine((v) => v === 'DELETE', 'Type DELETE exactly to confirm account deletion.'),
  })
  .strict();

export const renameSessionSchema = z
  .object({
    deviceName: z
      .string()
      .trim()
      .max(120, 'Device nickname cannot exceed 120 characters.')
      .nullable(),
  })
  .strict();

// ============================================================================
// 2. WORKSPACES, BUSINESSES, MEMBERS & INVITATIONS
// ============================================================================

export const createWorkspaceApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['PERSONAL', 'BUSINESS']),
  currencyCode: currencyCodeSchema,
  businessDetails: z
    .object({
      legalName: z.string().trim().min(2).max(160),
      industry: z.string().trim().min(2).max(80),
      taxId: z.string().trim().max(64).optional(),
      openingBalance: nonNegativeMoney.optional(),
    })
    .optional(),
});

export const switchWorkspaceSchema = z.object({
  workspaceId: positiveIdString,
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().email().max(191).toLowerCase(),
  role: z.enum(['ADMIN', 'ACCOUNTANT', 'EMPLOYEE']),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(255),
});

export const changeMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'ACCOUNTANT', 'EMPLOYEE']),
});

export const createBusinessApiSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  displayName: z.string().trim().min(2).max(120),
  businessType: z.string().trim().min(2).max(64).default('Private Limited'),
  industry: z.string().trim().min(2).max(80),
  taxId: z.string().trim().max(64).optional(),
  registrationNumber: z.string().trim().max(64).optional(),
  contactEmail: z.string().trim().email().max(191).optional(),
  contactPhone: z.string().trim().max(32).optional(),
  baseCurrency: currencyCodeSchema,
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(4),
  openingCashBalance: nonNegativeMoney.default(0),
  addressLine1: z.string().trim().max(255).optional(),
  city: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  website: z
    .string()
    .trim()
    .refine(isSafeStorageUrl, 'Website must be a valid http/https URL.')
    .optional(),
});

export const updateBusinessApiSchema = createBusinessApiSchema.partial();

// ============================================================================
// 3. ACCOUNTS, TRANSACTIONS, TRANSFERS & ATTACHMENTS
// ============================================================================

export const createAccountApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  institution: z.string().trim().min(2).max(120),
  accountType: z.enum([
    'CASH',
    'CHECKING',
    'SAVINGS',
    'CREDIT_CARD',
    'INVESTMENT',
    'BUSINESS_CURRENT',
    'BUSINESS_RESERVE',
    'MERCHANT',
  ]),
  maskedNumber: z.string().trim().max(32).optional(),
  currencyCode: currencyCodeSchema,
  openingBalance: nonNegativeMoney.default(0),
});

export const updateAccountApiSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  institution: z.string().trim().min(2).max(120).optional(),
  accountType: z
    .enum([
      'CASH',
      'CHECKING',
      'SAVINGS',
      'CREDIT_CARD',
      'INVESTMENT',
      'BUSINESS_CURRENT',
      'BUSINESS_RESERVE',
      'MERCHANT',
    ])
    .optional(),
  maskedNumber: z.string().trim().max(32).optional(),
  isActive: z.boolean().optional(),
});

export const createCategoryApiSchema = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']),
  colorHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code (e.g., #22D3EE).')
    .optional(),
  iconName: z.string().trim().max(48).optional(),
});

export const attachmentInputSchema = z.object({
  fileName: z.string().trim().min(1).max(191),
  mimeType: z
    .string()
    .trim()
    .regex(/^[a-z0-9.+\-]+\/[a-z0-9.+\-]+$/i, 'Invalid MIME type.'),
  fileSizeBytes: z.number().int().positive().max(25 * 1024 * 1024),
  storageUrl: z
    .string()
    .trim()
    .refine(isSafeStorageUrl, 'Attachment storageUrl must use http/https or /uploads/.'),
});

export const createTransactionApiSchema = z.object({
  accountId: positiveIdString,
  categoryId: positiveIdString.optional(),
  type: z.enum(['INCOME', 'EXPENSE']),
  amount: positiveMoney,
  currencyCode: currencyCodeSchema.optional(),
  transactionDate: isoDateString,
  description: z.string().trim().min(2).max(180),
  counterparty: z.string().trim().max(120).optional(),
  referenceNo: z.string().trim().max(64).optional(),
  status: z.enum(['PENDING', 'CLEARED', 'RECONCILED']).default('CLEARED'),
  notes: z.string().max(1000).optional(),
  attachments: z.array(attachmentInputSchema).max(5).optional(),
});

export const updateTransactionApiSchema = z
  .object({
    accountId: positiveIdString.optional(),
    categoryId: positiveIdString.nullable().optional(),
    type: z.enum(['INCOME', 'EXPENSE']).optional(),
    amount: positiveMoney.optional(),
    transactionDate: isoDateString.optional(),
    description: z.string().trim().min(2).max(180).optional(),
    counterparty: z.string().trim().max(120).nullable().optional(),
    referenceNo: z.string().trim().max(64).nullable().optional(),
    status: z.enum(['PENDING', 'CLEARED', 'RECONCILED']).optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a transaction.',
  });

export const listTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  type: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']).optional(),
  accountId: positiveIdString.optional(),
  categoryId: positiveIdString.optional(),
  from: isoDateString.optional(),
  to: isoDateString.optional(),
  minAmount: z.coerce.number().min(0).optional(),
  maxAmount: z.coerce.number().min(0).optional(),
  search: z.string().trim().max(120).optional(),
  includeInternalTransfers: z.enum(['true', 'false']).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});

export const createTransferApiSchema = z.object({
  fromAccountId: positiveIdString,
  toAccountId: positiveIdString,
  amount: positiveMoney,
  feeAmount: nonNegativeMoney.default(0),
  transferDate: isoDateString,
  referenceNo: z.string().trim().max(64).optional(),
  notes: z.string().max(255).optional(),
});

// ============================================================================
// 4. BUDGETS, GOALS, ASSETS, LIABILITIES, BILLS
// ============================================================================

export const createBudgetApiSchema = z.object({
  categoryId: positiveIdString.optional(),
  name: z.string().trim().min(2).max(120),
  scope: z.enum(['DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET']).default('OPERATING'),
  scopeLabel: z.string().trim().max(120).optional(),
  periodType: z.enum(['MONTHLY', 'QUARTERLY', 'YEARLY']).default('MONTHLY'),
  periodStart: isoDateString,
  periodEnd: isoDateString,
  limitAmount: positiveMoney,
  currencyCode: currencyCodeSchema.optional(),
  alertThresholdPct: z.number().int().min(10).max(100).default(80),
});

export const updateBudgetApiSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    scope: z.enum(['DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET']).optional(),
    scopeLabel: z.string().trim().max(120).nullable().optional(),
    categoryId: positiveIdString.nullable().optional(),
    limitAmount: positiveMoney.optional(),
    alertThresholdPct: z.number().int().min(10).max(100).optional(),
    periodStart: isoDateString.optional(),
    periodEnd: isoDateString.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a budget.',
  });

export const createGoalApiSchema = z.object({
  linkedAccountId: positiveIdString.optional(),
  title: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(64),
  targetAmount: positiveMoney,
  currentAmount: nonNegativeMoney.default(0),
  monthlyContribution: nonNegativeMoney.default(0),
  currencyCode: currencyCodeSchema.optional(),
  targetDate: isoDateString,
  featured: z.boolean().default(false),
});

export const updateGoalApiSchema = z
  .object({
    linkedAccountId: positiveIdString.nullable().optional(),
    title: z.string().trim().min(2).max(120).optional(),
    category: z.string().trim().min(2).max(64).optional(),
    targetAmount: positiveMoney.optional(),
    monthlyContribution: nonNegativeMoney.optional(),
    targetDate: isoDateString.optional(),
    status: z.enum(['ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED']).optional(),
    featured: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a savings goal.',
  });

export const contributeGoalApiSchema = z.object({
  amount: positiveMoney,
  fromAccountId: positiveIdString.optional(),
});

export const createAssetApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  assetType: z.enum([
    'REAL_ESTATE',
    'INVESTMENT',
    'VEHICLE',
    'CASH_EQUIVALENT',
    'EQUIPMENT',
    'OTHER',
  ]),
  currentValue: nonNegativeMoney,
  purchaseValue: nonNegativeMoney.optional(),
  currencyCode: currencyCodeSchema.optional(),
  liquidity: z.enum(['High', 'Medium', 'Low']).default('Medium'),
  valuationDate: isoDateString,
  notes: z.string().max(1000).optional(),
});

export const updateAssetApiSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    assetType: z
      .enum(['REAL_ESTATE', 'INVESTMENT', 'VEHICLE', 'CASH_EQUIVALENT', 'EQUIPMENT', 'OTHER'])
      .optional(),
    currentValue: nonNegativeMoney.optional(),
    purchaseValue: nonNegativeMoney.nullable().optional(),
    liquidity: z.enum(['High', 'Medium', 'Low']).optional(),
    valuationDate: isoDateString.optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update an asset.',
  });

export const createLiabilityApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  liabilityType: z.enum(['MORTGAGE', 'LOAN', 'CREDIT_LINE', 'TAX_PAYABLE', 'OTHER']),
  principalAmount: positiveMoney,
  outstandingBalance: nonNegativeMoney,
  interestRate: z.number().min(0).max(100).optional(),
  currencyCode: currencyCodeSchema.optional(),
  dueDate: isoDateString.optional(),
  lenderName: z.string().trim().max(120).optional(),
  notes: z.string().max(1000).optional(),
});

export const updateLiabilityApiSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    liabilityType: z.enum(['MORTGAGE', 'LOAN', 'CREDIT_LINE', 'TAX_PAYABLE', 'OTHER']).optional(),
    principalAmount: positiveMoney.optional(),
    outstandingBalance: nonNegativeMoney.optional(),
    interestRate: z.number().min(0).max(100).nullable().optional(),
    dueDate: isoDateString.nullable().optional(),
    lenderName: z.string().trim().max(120).nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a liability.',
  });

export const createBillApiSchema = z.object({
  vendorId: positiveIdString.optional(),
  categoryId: positiveIdString.optional(),
  accountId: positiveIdString.optional(),
  entryType: z.enum(['VENDOR_BILL', 'PURCHASE']).default('VENDOR_BILL'),
  referenceNo: z.string().trim().max(64).optional(),
  title: z.string().trim().min(2).max(140),
  providerName: z.string().trim().min(2).max(120),
  amount: positiveMoney,
  currencyCode: currencyCodeSchema.optional(),
  dueDate: isoDateString,
  recurrence: z.enum(['ONCE', 'MONTHLY', 'QUARTERLY', 'YEARLY']).default('MONTHLY'),
  autopay: z.boolean().default(false),
  notes: z.string().max(1000).optional(),
});

export const updateBillApiSchema = z
  .object({
    entryType: z.enum(['VENDOR_BILL', 'PURCHASE']).optional(),
    referenceNo: z.string().trim().max(64).nullable().optional(),
    title: z.string().trim().min(2).max(140).optional(),
    providerName: z.string().trim().min(2).max(120).optional(),
    amount: positiveMoney.optional(),
    dueDate: isoDateString.optional(),
    recurrence: z.enum(['ONCE', 'MONTHLY', 'QUARTERLY', 'YEARLY']).optional(),
    autopay: z.boolean().optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a bill.',
  });

export const payBillApiSchema = z.object({
  accountId: positiveIdString,
  paymentMethod: z
    .enum(['BANK_TRANSFER', 'UPI', 'CARD', 'CASH', 'CHEQUE', 'GATEWAY'])
    .default('BANK_TRANSFER'),
  paymentDate: isoDateString.optional(),
  referenceNo: z.string().trim().max(64).optional(),
});

// ============================================================================
// 5. CUSTOMERS, VENDORS, PRODUCTS, INVOICES, PAYMENTS
// ============================================================================

export const createCustomerApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(160).optional(),
  email: z.string().trim().email().max(191).optional(),
  phone: z.string().trim().max(32).optional(),
  taxId: z.string().trim().max(64).optional(),
  billingAddress: z.string().max(500).optional(),
  currencyCode: currencyCodeSchema.optional(),
  openingReceivable: nonNegativeMoney.default(0),
});

export const updateCustomerApiSchema = createCustomerApiSchema
  .extend({ isActive: z.boolean().optional() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a customer.',
  });

export const createVendorApiSchema = z.object({
  name: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(160).optional(),
  email: z.string().trim().email().max(191).optional(),
  phone: z.string().trim().max(32).optional(),
  taxId: z.string().trim().max(64).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  currencyCode: currencyCodeSchema.optional(),
  openingPayable: nonNegativeMoney.default(0),
});

export const updateVendorApiSchema = createVendorApiSchema
  .extend({ isActive: z.boolean().optional() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a vendor.',
  });

export const createProductApiSchema = z.object({
  sku: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(140),
  description: z.string().max(1000).optional(),
  itemType: z.enum(['PRODUCT', 'SERVICE', 'SUBSCRIPTION']).default('SERVICE'),
  unitPrice: nonNegativeMoney,
  costPrice: nonNegativeMoney.optional(),
  taxRatePct: z.number().min(0).max(100).default(18),
  currencyCode: currencyCodeSchema.optional(),
  isActive: z.boolean().default(true),
});

export const updateProductApiSchema = createProductApiSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a product or service.',
  });

const invoiceLineItemSchema = z.object({
  productId: positiveIdString.optional(),
  description: z.string().trim().min(1).max(255),
  quantity: z.number().positive().max(1_000_000),
  unitPrice: nonNegativeMoney,
  taxRatePct: z.number().min(0).max(100).default(0),
});

export const createInvoiceApiSchema = z.object({
  customerId: positiveIdString,
  invoiceNumber: z.string().trim().min(2).max(64),
  issueDate: isoDateString,
  dueDate: isoDateString,
  currencyCode: currencyCodeSchema.optional(),
  discountTotal: nonNegativeMoney.default(0),
  // Strictly disallow creating an invoice as PAID without recording a payment
  status: z.enum(['DRAFT', 'SENT']).default('SENT'),
  notes: z.string().max(1000).optional(),
  items: z.array(invoiceLineItemSchema).min(1, 'Invoice must include at least one line item.'),
});

export const updateInvoiceApiSchema = z
  .object({
    customerId: positiveIdString.optional(),
    invoiceNumber: z.string().trim().min(2).max(64).optional(),
    issueDate: isoDateString.optional(),
    dueDate: isoDateString.optional(),
    discountTotal: nonNegativeMoney.optional(),
    // Strictly forbid marking PAID or PARTIALLY_PAID directly; payments must be recorded via /payments
    status: z.enum(['DRAFT', 'SENT', 'VOID']).optional(),
    notes: z.string().max(1000).nullable().optional(),
    items: z.array(invoiceLineItemSchema).min(1).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update an invoice.',
  });

export const createPaymentApiSchema = z
  .object({
    invoiceId: positiveIdString.optional(),
    billId: positiveIdString.optional(),
    accountId: positiveIdString,
    direction: z.enum(['INBOUND', 'OUTBOUND']),
    paymentMethod: z.enum(['BANK_TRANSFER', 'UPI', 'CARD', 'CASH', 'CHEQUE', 'GATEWAY']),
    amount: positiveMoney,
    paymentDate: isoDateString,
    referenceNo: z.string().trim().max(64).optional(),
    notes: z.string().max(255).optional(),
  })
  .refine((data) => Boolean(data.invoiceId || data.billId), {
    message: 'Payment must reference either an invoiceId or a billId.',
  })
  .refine((data) => !(data.invoiceId && data.billId), {
    message: 'Payment cannot reference both an invoiceId and a billId simultaneously.',
  });

// ============================================================================
// 6. PAGINATION & ANALYTICS FILTERS
// ============================================================================

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const dateRangeQuerySchema = z.object({
  from: isoDateString.optional(),
  to: isoDateString.optional(),
});

export const profitLossQuerySchema = dateRangeQuerySchema.extend({
  depreciation: z.coerce.number().min(0).max(999_999_999_999).optional(),
  taxProvision: z.coerce.number().min(0).max(999_999_999_999).optional(),
  otherIncome: z.coerce.number().min(0).max(999_999_999_999).optional(),
  otherExpense: z.coerce.number().min(0).max(999_999_999_999).optional(),
});

export const REPORT_DATE_PRESET_VALUES = [
  'today',
  'this_week',
  'this_month',
  'last_month',
  'this_quarter',
  'this_year',
  'custom',
] as const;

export const PERSONAL_REPORT_TYPE_VALUES = [
  'monthly_income',
  'monthly_expense',
  'spending_category',
  'savings',
  'assets_liabilities',
  'net_worth',
  'personal_cash_flow',
  'yearly_summary',
] as const;

export const BUSINESS_REPORT_TYPE_VALUES = [
  'business_revenue',
  'business_expense',
  'profit_loss',
  'business_cash_flow',
  'accounts_receivable',
  'accounts_payable',
  'pending_invoices',
  'vendor_payments',
  'business_budget',
  'gst_summary',
] as const;

export const reportFilterQuerySchema = profitLossQuerySchema.extend({
  preset: z.enum(REPORT_DATE_PRESET_VALUES).default('this_month'),
});

export const exportReportQuerySchema = reportFilterQuerySchema.extend({
  scope: z.enum(['personal', 'business']),
  reportType: z.enum([...PERSONAL_REPORT_TYPE_VALUES, ...BUSINESS_REPORT_TYPE_VALUES]),
  format: z.enum(['pdf', 'xlsx', 'csv']).default('pdf'),
});

export const renderExportBodySchema = z.object({
  format: z.enum(['pdf', 'xlsx', 'csv']).default('xlsx'),
  document: z.object({
    scope: z.enum(['personal', 'business']),
    reportType: z.enum([...PERSONAL_REPORT_TYPE_VALUES, ...BUSINESS_REPORT_TYPE_VALUES]),
    title: z.string().trim().min(1).max(160),
    subtitle: z.string().trim().max(320),
    workspaceName: z.string().trim().min(1).max(140),
    workspaceSubtitle: z.string().trim().max(220).optional(),
    gstin: z.string().trim().max(40).optional(),
    currency: currencyCodeSchema,
    periodLabel: z.string().trim().min(1).max(120),
    fromDate: z.string().trim().max(32),
    toDate: z.string().trim().max(32),
    generatedAtIso: z.string().trim().max(48),
    kpis: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(80),
          value: z.number().finite(),
          formattedValue: z.string().trim().max(80),
          tone: z.enum(['neutral', 'positive', 'negative', 'accent']).optional(),
          helper: z.string().trim().max(120).optional(),
        })
      )
      .max(8),
    columns: z
      .array(
        z.object({
          key: z.string().trim().min(1).max(64),
          label: z.string().trim().min(1).max(64),
          align: z.enum(['left', 'right']).optional(),
          format: z.enum(['text', 'currency', 'percent', 'number', 'date']).optional(),
        })
      )
      .min(1)
      .max(20),
    rows: z
      .array(z.record(z.string().max(64), z.union([z.string().max(240), z.number().finite(), z.null()])))
      .max(1000),
    definitions: z
      .array(
        z.object({
          label: z.string().trim().max(80),
          description: z.string().trim().max(400),
        })
      )
      .max(20)
      .optional(),
    reconciliation: z.object({
      reconciled: z.boolean(),
      sourceLabel: z.string().trim().max(160),
      reportedTotal: z.number().finite(),
      ledgerTotal: z.number().finite(),
      variance: z.number().finite(),
      excludedInternalTransfersCount: z.number().int().min(0),
      excludedInternalTransfersVolume: z.number().finite().min(0),
      notes: z.string().trim().max(320),
    }),
  }),
});

// ============================================================================
// 7. ADVANCED AI FINANCE INTELLIGENCE (Modules 1-6)
// ============================================================================

export const AI_REPORT_KIND_VALUES = [
  'monthly_summary',
  'yearly_summary',
  'personal_spending_analysis',
  'business_performance_analysis',
  'profit_loss_explanation',
  'cash_flow_insights',
] as const;

export const AI_ANOMALY_REVIEW_STATUS_VALUES = [
  'OPEN',
  'CONFIRMED_LEGITIMATE',
  'FLAGGED_SUSPICIOUS',
  'DISMISSED',
] as const;

const aiChatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(3000),
});

export const aiChatRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message is required.').max(2000),
  conversationId: positiveIdString.optional(),
  history: z.array(aiChatTurnSchema).max(16).optional(),
});

export const aiForecastQuerySchema = z.object({
  horizonMonths: z.coerce.number().int().min(1).max(12).default(6),
});

export const aiAnomalyReviewSchema = z.object({
  status: z.enum(['CONFIRMED_LEGITIMATE', 'FLAGGED_SUSPICIOUS', 'DISMISSED']),
  reviewNote: z.string().trim().max(500).optional(),
});

export const aiGenerateReportSchema = z.object({
  reportKind: z.enum(AI_REPORT_KIND_VALUES),
});

// Strictly separated workspace snapshots for live preview AI gateway
const gatewayAccountSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(140),
  accountType: z.string().trim().min(1).max(60),
  balance: z.number().finite(),
});

const gatewayTransactionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  date: z.string().trim().min(7).max(32),
  amount: z.number().finite().min(0),
  type: z.enum(['income', 'expense', 'transfer']),
  category: z.string().trim().min(1).max(100),
  merchant: z.string().trim().max(140).optional(),
  description: z.string().trim().max(240).optional(),
  isInternalTransfer: z.boolean().optional(),
});

const gatewayBudgetSchema = z.object({
  id: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1).max(100),
  limitAmount: z.number().finite().min(0),
  spentAmount: z.number().finite().min(0),
  previousSpent: z.number().finite().min(0).optional(),
});

const gatewayObligationSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  amount: z.number().finite().min(0),
  dueDate: z.string().trim().max(32),
  status: z.string().trim().max(40),
});

const gatewayPersonalContextSchema = z
  .object({
    scope: z.literal('personal'),
    workspaceId: z.string().trim().min(1).max(80),
    workspaceName: z.string().trim().min(1).max(140),
    currency: currencyCodeSchema,
    accounts: z.array(gatewayAccountSchema).max(100),
    transactions: z.array(gatewayTransactionSchema).max(2000),
    budgets: z.array(gatewayBudgetSchema).max(100),
    goals: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(80),
          title: z.string().trim().min(1).max(140),
          targetAmount: z.number().finite().min(0),
          currentAmount: z.number().finite().min(0),
          monthlyContribution: z.number().finite().min(0),
          deadline: z.string().trim().max(40),
        })
      )
      .max(100),
    assets: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(140),
          value: z.number().finite().min(0),
          category: z.string().trim().max(80),
        })
      )
      .max(100),
    liabilities: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(140),
          balance: z.number().finite().min(0),
          category: z.string().trim().max(80),
        })
      )
      .max(100),
    upcomingBills: z.array(gatewayObligationSchema).max(200),
  })
  .strict();

const gatewayBusinessContextSchema = z
  .object({
    scope: z.literal('business'),
    workspaceId: z.string().trim().min(1).max(80),
    workspaceName: z.string().trim().min(1).max(140),
    legalName: z.string().trim().min(1).max(180),
    currency: currencyCodeSchema,
    gstin: z.string().trim().max(40).nullable().optional(),
    accounts: z.array(gatewayAccountSchema).max(100),
    transactions: z.array(gatewayTransactionSchema).max(2000),
    invoices: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(80),
          invoiceNumber: z.string().trim().min(1).max(64),
          customerName: z.string().trim().min(1).max(140),
          issueDate: z.string().trim().max(32),
          dueDate: z.string().trim().max(32),
          totalAmount: z.number().finite().min(0),
          paidAmount: z.number().finite().min(0),
          balanceDue: z.number().finite().min(0),
          status: z.string().trim().max(40),
        })
      )
      .max(500),
    vendorBills: z.array(gatewayObligationSchema).max(500),
    budgets: z.array(gatewayBudgetSchema).max(100),
  })
  .strict();

const gatewayContextUnionSchema = z.discriminatedUnion('scope', [
  gatewayPersonalContextSchema,
  gatewayBusinessContextSchema,
]);

export const aiGatewayChatSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a financial question.').max(2000),
  history: z.array(aiChatTurnSchema).max(16).optional(),
  context: gatewayContextUnionSchema,
});

export const aiGatewayAnalyticsSchema = z.object({
  horizonMonths: z.number().int().min(1).max(12).default(6),
  context: gatewayContextUnionSchema,
});

export const aiGatewayReportSchema = z.object({
  reportKind: z.enum(AI_REPORT_KIND_VALUES),
  context: gatewayContextUnionSchema,
});

// ============================================================================
// 8. AI RECEIPT SCANNER & DOCUMENT MANAGEMENT
// ============================================================================

export const DOCUMENT_STATUS_VALUES = [
  'UPLOADED',
  'PROCESSING',
  'REVIEW_REQUIRED',
  'CONFIRMED',
  'FAILED',
] as const;

export const DOCUMENT_KIND_VALUES = [
  'RECEIPT_IMAGE',
  'SHOPPING_BILL',
  'EXPENSE_RECEIPT',
  'BUSINESS_PURCHASE_INVOICE',
  'PDF_DOCUMENT',
  'OTHER',
] as const;

export const documentLineItemSchema = z.object({
  description: z.string().trim().min(1, 'Line item description is required.').max(180),
  quantity: z.number().finite().positive('Quantity must be > 0.').max(1_000_000),
  unitPrice: z.number().finite().min(0, 'Unit price cannot be negative.').max(999_999_999),
  lineTotal: z.number().finite().min(0, 'Line total cannot be negative.').max(999_999_999),
});

export const updateDocumentReviewSchema = z
  .object({
    merchantName: z.string().trim().max(140).nullable().optional(),
    transactionDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Transaction date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    totalAmount: z.number().finite().min(0).max(999_999_999).nullable().optional(),
    taxAmount: z.number().finite().min(0).max(999_999_999).nullable().optional(),
    currency: currencyCodeSchema.optional(),
    invoiceNumber: z.string().trim().max(64).nullable().optional(),
    category: z.string().trim().min(1).max(80).nullable().optional(),
    documentKind: z.enum(DOCUMENT_KIND_VALUES).optional(),
    lineItems: z.array(documentLineItemSchema).max(50).optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .strict();

export const confirmDocumentSchema = z.object({
  merchantName: z.string().trim().min(1, 'Merchant name is required to confirm.').max(140),
  transactionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Transaction date must be YYYY-MM-DD.'),
  totalAmount: z.number().finite().positive('Total amount must be greater than 0.').max(999_999_999),
  taxAmount: z.number().finite().min(0).max(999_999_999).nullable().optional(),
  currency: currencyCodeSchema.default('INR'),
  invoiceNumber: z.string().trim().max(64).nullable().optional(),
  category: z.string().trim().min(1, 'Category is required to confirm.').max(80),
  documentKind: z.enum(DOCUMENT_KIND_VALUES).optional(),
  lineItems: z.array(documentLineItemSchema).max(50).optional(),
  notes: z.string().max(1000).nullable().optional(),
  // Optional Prisma accountId/categoryId for authenticated DB transaction creation
  accountId: positiveIdString.optional(),
  categoryId: positiveIdString.optional(),
  // Optional client-linked record metadata when confirming inside live workspace preview
  attachedTransactionId: z.string().trim().max(80).nullable().optional(),
  attachedTransactionLabel: z.string().trim().max(180).nullable().optional(),
  attachedInvoiceId: z.string().trim().max(80).nullable().optional(),
  attachedInvoiceLabel: z.string().trim().max(180).nullable().optional(),
});

export const attachDocumentSchema = z
  .object({
    transactionId: z.string().trim().max(80).nullable().optional(),
    transactionLabel: z.string().trim().max(180).nullable().optional(),
    invoiceId: z.string().trim().max(80).nullable().optional(),
    invoiceLabel: z.string().trim().max(180).nullable().optional(),
  })
  .strict();

export const signedUrlRequestSchema = z.object({
  disposition: z.enum(['inline', 'attachment']).default('inline'),
});

export const archiveDocumentSchema = z.object({
  archived: z.boolean().default(true),
});

export const listDocumentsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  status: z.enum(DOCUMENT_STATUS_VALUES).optional(),
  archived: z
    .enum(['true', 'false', 'all'])
    .default('false'),
  from: isoDateString.optional(),
  to: isoDateString.optional(),
});

// ============================================================================
// 9. SYSTEM MODULES: NOTIFICATIONS, SETTINGS, AUDIT LOGS & SUPPORT
// ============================================================================

export const AUDIT_ACTION_VALUES = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_PASSWORD_CHANGED',
  'PASSWORD_CHANGED',
  'SESSION_REVOKED',
  'ALL_OTHER_SESSIONS_REVOKED',
  'DEVICE_RENAMED',
  'SESSION_EXPIRED',
  'WORKSPACE_CREATED',
  'MEMBER_INVITED',
  'MEMBER_ROLE_CHANGED',
  'MEMBER_REMOVED',
  'FINANCIAL_RECORD_MODIFIED',
  'INVOICE_CREATED',
  'INVOICE_PAYMENT_RECORDED',
  'DOCUMENT_UPLOADED',
  'DOCUMENT_CONFIRMED',
  'DOCUMENT_SIGNED_ACCESS',
  'DOCUMENT_ARCHIVED',
  'SETTINGS_UPDATED',
  'SUPPORT_TICKET_CREATED',
] as const;

export const notificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    emailDigestEnabled: z.boolean().optional(),
    billReminders: z.boolean().optional(),
    invoiceDueReminders: z.boolean().optional(),
    paymentReceivedAlerts: z.boolean().optional(),
    overduePaymentAlerts: z.boolean().optional(),
    budgetThresholdAlerts: z.boolean().optional(),
    savingsGoalAlerts: z.boolean().optional(),
    aiAnomalyAlerts: z.boolean().optional(),
    monthlyReportAlerts: z.boolean().optional(),
  })
  .strict();

export const syncNotificationsBodySchema = z.object({
  bills: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        title: z.string().trim().min(1).max(160),
        provider: z.string().trim().max(120).optional(),
        amount: z.number().finite().min(0),
        dueDate: z.string().trim().max(32),
        status: z.string().trim().max(40),
      })
    )
    .max(200)
    .optional(),
  invoices: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        invoiceNumber: z.string().trim().min(1).max(64),
        customerName: z.string().trim().min(1).max(140),
        totalAmount: z.number().finite().min(0),
        paidAmount: z.number().finite().min(0),
        balanceDue: z.number().finite().min(0),
        dueDate: z.string().trim().max(32),
        status: z.string().trim().max(40),
      })
    )
    .max(500)
    .optional(),
  budgets: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        category: z.string().trim().min(1).max(100),
        limitAmount: z.number().finite().min(0),
        spentAmount: z.number().finite().min(0),
      })
    )
    .max(100)
    .optional(),
  goals: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        title: z.string().trim().min(1).max(140),
        targetAmount: z.number().finite().min(0),
        currentAmount: z.number().finite().min(0),
      })
    )
    .max(100)
    .optional(),
  anomalies: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        title: z.string().trim().min(1).max(160),
        amount: z.number().finite().min(0),
        severity: z.string().trim().max(32).optional(),
      })
    )
    .max(100)
    .optional(),
  recentPayments: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        label: z.string().trim().min(1).max(160),
        amount: z.number().finite().min(0),
        date: z.string().trim().max(32),
      })
    )
    .max(100)
    .optional(),
});

export const personalSettingsUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120).optional(),
    phone: z.string().trim().max(32).optional(),
    defaultCurrency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
    timezone: z.string().trim().min(3).max(64).optional(),
    theme: z.enum(['dark', 'light']).optional(),
    security: z
      .object({
        twoFactorEnabled: z.boolean().optional(),
        loginAlertsEnabled: z.boolean().optional(),
        sessionTimeoutMinutes: z.number().int().min(10).max(1440).optional(),
        revokeOnPasswordChange: z.boolean().optional(),
      })
      .strict()
      .optional(),
    notificationPreferences: notificationPreferencesSchema.optional(),
  })
  .strict();

export const workspaceChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(6, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters.')
      .max(128)
      .regex(/[A-Z]/, 'New password must include an uppercase letter.')
      .regex(/[a-z]/, 'New password must include a lowercase letter.')
      .regex(/[0-9]/, 'New password must include a number.'),
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must differ from current password.',
    path: ['newPassword'],
  });

export const invoiceSettingsSchema = z
  .object({
    prefix: z
      .string()
      .trim()
      .min(1, 'Invoice prefix is required.')
      .max(16)
      .regex(/^[A-Za-z0-9/_-]+$/, 'Invoice prefix may only contain letters, numbers, -, _, or /.')
      .optional(),
    nextInvoiceNumber: z.number().int().min(1).max(9_999_999).optional(),
    paymentTermsDays: z.number().int().min(0).max(365).optional(),
    defaultGstRatePct: z.number().min(0).max(100).optional(),
    showGstinOnInvoice: z.boolean().optional(),
    autoRemindDueDays: z.number().int().min(0).max(60).optional(),
    footerNotes: z.string().trim().max(600).optional(),
  })
  .strict();

export const businessSettingsUpdateSchema = z
  .object({
    companyName: z.string().trim().min(2).max(120).optional(),
    legalName: z.string().trim().min(2).max(160).optional(),
    businessType: z.string().trim().min(2).max(64).optional(),
    industry: z.string().trim().min(2).max(80).optional(),
    gstin: z.string().trim().max(32).optional(),
    pan: z.string().trim().max(20).optional(),
    contactEmail: z.string().trim().email('Invalid business contact email.').max(191).or(z.literal('')).optional(),
    contactPhone: z.string().trim().max(32).optional(),
    website: z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Website must be a valid http/https URL.')
      .optional(),
    address: z.string().trim().max(300).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    country: z.string().trim().max(80).optional(),
    defaultCurrency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
    financialYear: z.string().trim().min(3).max(32).optional(),
    fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
    invoiceSettings: invoiceSettingsSchema.optional(),
    notificationPreferences: notificationPreferencesSchema.optional(),
  })
  .strict();

export const recordAuditEventSchema = z.object({
  action: z.enum(AUDIT_ACTION_VALUES),
  severity: z.enum(['info', 'warning', 'critical']).optional(),
  entityType: z.string().trim().min(1).max(64),
  entityId: z.string().trim().max(64).nullable().optional(),
  summary: z.string().trim().min(3).max(300),
  actorName: z.string().trim().max(120).optional(),
  actorEmail: z.string().trim().max(191).optional(),
  actorRole: z.string().trim().max(32).optional(),
  metadata: z.record(z.string().max(64), z.unknown()).optional(),
});

export const listAuditLogsQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(4, 'Subject must be at least 4 characters.').max(180),
  category: z.enum([
    'Account & Security',
    'Personal Finance',
    'Business & Invoicing',
    'AI & Receipt Scanner',
    'Reports & Exports',
    'Billing & Plans',
    'Bug Report',
    'Other',
  ]),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  message: z.string().trim().min(10, 'Please include at least 10 characters in your message.').max(4000),
  contactEmail: z.string().trim().email('Please provide a valid contact email.').max(191),
});




