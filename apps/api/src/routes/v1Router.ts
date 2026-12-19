import { Router } from 'express';
import { checkDatabaseHealth } from '../config/database';
import { getGeminiHealthStatus } from '../services/geminiClient';
import { getDocumentStorageStatus } from '../services/privateDocumentStorage';
import * as aiCtrl from '../controllers/aiIntelligenceController';
import * as authWorkspaceCtrl from '../controllers/authWorkspaceController';
import * as businessCtrl from '../controllers/businessController';
import * as documentCtrl from '../controllers/documentController';
import * as financeCtrl from '../controllers/financeController';
import * as systemCtrl from '../controllers/systemController';
import {
  requireAuth,
  requireBusinessWorkspace,
  requirePersonalWorkspace,
  requireWorkspaceAccess,
} from '../middleware/authMiddleware';
import {
  aiRateLimiter,
  authRateLimiter,
  documentUploadRateLimiter,
  invitationRateLimiter,
  passwordRecoveryRateLimiter,
} from '../middleware/rateLimitMiddleware';
import { asyncHandler, validateBody, validateQuery } from '../middleware/validateRequest';
import { sendSuccess } from '../utils/apiResponse';
import {
  acceptInvitationSchema,
  aiAnomalyReviewSchema,
  aiChatRequestSchema,
  aiForecastQuerySchema,
  aiGatewayAnalyticsSchema,
  aiGatewayChatSchema,
  aiGatewayReportSchema,
  aiGenerateReportSchema,
  archiveDocumentSchema,
  attachDocumentSchema,
  attachmentInputSchema,
  businessSettingsUpdateSchema,
  changeMemberRoleSchema,
  changePasswordSchema,
  confirmDocumentSchema,
  contributeGoalApiSchema,
  createAccountApiSchema,
  createAssetApiSchema,
  createBillApiSchema,
  createBudgetApiSchema,
  createBusinessApiSchema,
  createCategoryApiSchema,
  createCustomerApiSchema,
  createGoalApiSchema,
  createInvoiceApiSchema,
  createLiabilityApiSchema,
  createPaymentApiSchema,
  createProductApiSchema,
  createSupportTicketSchema,
  createTransactionApiSchema,
  createTransferApiSchema,
  createVendorApiSchema,
  createWorkspaceApiSchema,
  dateRangeQuerySchema,
  exportReportQuerySchema,
  forgotPasswordSchema,
  inviteMemberSchema,
  listAuditLogsQuerySchema,
  accountDeletionSchema,
  listDocumentsQuerySchema,
  listTransactionsQuerySchema,
  loginApiSchema,
  notificationPreferencesSchema,
  payBillApiSchema,
  personalSettingsUpdateSchema,
  profitLossQuerySchema,
  recordAuditEventSchema,
  registerApiSchema,
  renameSessionSchema,
  renderExportBodySchema,
  reportFilterQuerySchema,
  requestEmailChangeSchema,
  resetPasswordSchema,
  signedUrlRequestSchema,
  switchWorkspaceSchema,
  syncNotificationsBodySchema,
  twoFactorCodeSchema,
  twoFactorDisableSchema,
  twoFactorSetupStartSchema,
  twoFactorVerifyLoginSchema,
  updateAccountApiSchema,
  updateAssetApiSchema,
  updateBillApiSchema,
  updateBudgetApiSchema,
  updateBusinessApiSchema,
  updateCustomerApiSchema,
  updateDocumentReviewSchema,
  updateGoalApiSchema,
  updateInvoiceApiSchema,
  updateLiabilityApiSchema,
  updateProductApiSchema,
  updateProfileSchema,
  updateTransactionApiSchema,
  updateVendorApiSchema,
  verifyEmailSchema,
  workspaceChangePasswordSchema,
} from '../validators/apiValidators';

const ADMIN_WRITE_ROLES = ['OWNER', 'ADMIN'] as const;
const ACCOUNTING_WRITE_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;

export const v1Router = Router();

/* ============================================================================
 * HEALTH & SCHEMA METADATA
 * ========================================================================== */
v1Router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const db = await checkDatabaseHealth();
    const storage = getDocumentStorageStatus();
    const gemini = getGeminiHealthStatus();
    sendSuccess(res, {
      service: 'fintrack-api',
      version: 'v1',
      status: 'ok',
      database: db,
      storage,
      gemini,
      auth: {
        passwordHashing: 'argon2id',
        sessionTransport: 'httpOnly-cookie+bearer',
        rbacRoles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'EMPLOYEE'],
      },
      modules: [
        '/auth',
        '/users',
        '/workspaces',
        '/accounts',
        '/transactions',
        '/budgets',
        '/goals',
        '/assets',
        '/liabilities',
        '/businesses',
        '/customers',
        '/vendors',
        '/products',
        '/invoices',
        '/payments',
        '/bills',
        '/analytics',
        '/reports',
        '/ai',
        '/documents',
        '/notifications',
        '/system',
      ],
    });
  })
);

v1Router.get(
  '/ready',
  asyncHandler(async (_req, res) => {
    const db = await checkDatabaseHealth({ retries: 2 });
    const storage = getDocumentStorageStatus();
    const gemini = getGeminiHealthStatus();
    const ready = db.connected && storage.configured;
    res.status(ready ? 200 : 503).json({
      success: ready,
      data: {
        service: 'fintrack-api',
        version: 'v1',
        ready,
        database: db,
        storage,
        gemini,
      },
      meta: {
        timestamp: new Date().toISOString(),
      },
    });
  })
);

/* ============================================================================
 * 1. /auth (Argon2id + Secure HTTP-Only Session Cookies + Rate Limiting)
 * ========================================================================== */
const authRouter = Router();
authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(registerApiSchema),
  asyncHandler(authWorkspaceCtrl.register)
);
authRouter.post(
  '/login',
  authRateLimiter,
  validateBody(loginApiSchema),
  asyncHandler(authWorkspaceCtrl.login)
);
authRouter.post('/logout', asyncHandler(authWorkspaceCtrl.logout));
authRouter.post(
  '/forgot-password',
  passwordRecoveryRateLimiter,
  validateBody(forgotPasswordSchema),
  asyncHandler(authWorkspaceCtrl.forgotPassword)
);
authRouter.post(
  '/reset-password',
  passwordRecoveryRateLimiter,
  validateBody(resetPasswordSchema),
  asyncHandler(authWorkspaceCtrl.resetPassword)
);
authRouter.post(
  '/verify-email',
  passwordRecoveryRateLimiter,
  validateBody(verifyEmailSchema),
  asyncHandler(authWorkspaceCtrl.verifyEmail)
);
authRouter.post(
  '/resend-verification',
  requireAuth,
  passwordRecoveryRateLimiter,
  asyncHandler(authWorkspaceCtrl.resendVerification)
);
authRouter.post(
  '/change-password',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(changePasswordSchema),
  asyncHandler(authWorkspaceCtrl.changePassword)
);
authRouter.get('/sessions', requireAuth, asyncHandler(authWorkspaceCtrl.listSessions));
authRouter.patch(
  '/sessions/:sessionId',
  requireAuth,
  validateBody(renameSessionSchema),
  asyncHandler(authWorkspaceCtrl.renameSession)
);
authRouter.delete(
  '/sessions/:sessionId',
  requireAuth,
  asyncHandler(authWorkspaceCtrl.revokeSession)
);
authRouter.post(
  '/sessions/revoke-others',
  requireAuth,
  asyncHandler(authWorkspaceCtrl.revokeOtherSessions)
);
authRouter.get('/login-history', requireAuth, asyncHandler(authWorkspaceCtrl.loginHistory));
authRouter.get(
  '/security-events',
  requireAuth,
  asyncHandler(authWorkspaceCtrl.listSecurityEvents)
);
authRouter.post(
  '/2fa/verify-login',
  authRateLimiter,
  validateBody(twoFactorVerifyLoginSchema),
  asyncHandler(authWorkspaceCtrl.verifyTwoFactorLogin)
);
authRouter.post(
  '/2fa/setup/start',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(twoFactorSetupStartSchema),
  asyncHandler(authWorkspaceCtrl.startTwoFactorSetup)
);
authRouter.post(
  '/2fa/setup/confirm',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(twoFactorCodeSchema),
  asyncHandler(authWorkspaceCtrl.confirmTwoFactorSetup)
);
authRouter.post(
  '/2fa/recovery-codes/regenerate',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(twoFactorSetupStartSchema),
  asyncHandler(authWorkspaceCtrl.regenerateRecoveryCodes)
);
authRouter.post(
  '/2fa/disable',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(twoFactorDisableSchema),
  asyncHandler(authWorkspaceCtrl.disableTwoFactor)
);
authRouter.post(
  '/email/change-request',
  requireAuth,
  passwordRecoveryRateLimiter,
  validateBody(requestEmailChangeSchema),
  asyncHandler(authWorkspaceCtrl.requestEmailChange)
);
authRouter.get('/me', requireAuth, asyncHandler(authWorkspaceCtrl.me));
v1Router.use('/auth', authRouter);

/* ============================================================================
 * 2. /users
 * ========================================================================== */
const usersRouter = Router();
usersRouter.use(requireAuth);
usersRouter.get('/me', asyncHandler(authWorkspaceCtrl.getProfile));
usersRouter.patch('/me', validateBody(updateProfileSchema), asyncHandler(authWorkspaceCtrl.updateProfile));
usersRouter.get('/me/export', asyncHandler(authWorkspaceCtrl.exportAccountData));
usersRouter.post(
  '/me/delete-request',
  passwordRecoveryRateLimiter,
  validateBody(accountDeletionSchema),
  asyncHandler(authWorkspaceCtrl.deleteAccount)
);
v1Router.use('/users', usersRouter);

/* ============================================================================
 * 3. /workspaces (Personal + Multi-Business Switching, Invitations & RBAC)
 * ========================================================================== */
const workspacesRouter = Router();
workspacesRouter.use(requireAuth);
workspacesRouter.get('/', asyncHandler(authWorkspaceCtrl.listWorkspaces));
workspacesRouter.post(
  '/',
  validateBody(createWorkspaceApiSchema),
  asyncHandler(authWorkspaceCtrl.createWorkspace)
);
workspacesRouter.post(
  '/switch',
  validateBody(switchWorkspaceSchema),
  asyncHandler(authWorkspaceCtrl.switchWorkspace)
);
workspacesRouter.post(
  '/invitations/accept',
  invitationRateLimiter,
  validateBody(acceptInvitationSchema),
  asyncHandler(authWorkspaceCtrl.acceptInvitation)
);
workspacesRouter.get(
  '/:workspaceId/members',
  requireWorkspaceAccess(),
  asyncHandler(authWorkspaceCtrl.listWorkspaceMembers)
);
workspacesRouter.patch(
  '/:workspaceId/members/:memberId/role',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  validateBody(changeMemberRoleSchema),
  asyncHandler(authWorkspaceCtrl.changeMemberRole)
);
workspacesRouter.delete(
  '/:workspaceId/members/:memberId',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  asyncHandler(authWorkspaceCtrl.removeMember)
);
workspacesRouter.get(
  '/:workspaceId/invitations',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  asyncHandler(authWorkspaceCtrl.listWorkspaceInvitations)
);
workspacesRouter.post(
  '/:workspaceId/invitations',
  invitationRateLimiter,
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  validateBody(inviteMemberSchema),
  asyncHandler(authWorkspaceCtrl.inviteMember)
);
workspacesRouter.post(
  '/:workspaceId/invitations/:invitationId/revoke',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  asyncHandler(authWorkspaceCtrl.revokeInvitation)
);
v1Router.use('/workspaces', workspacesRouter);

/* ============================================================================
 * 3B. /personal (Authenticated user's Personal Finance workspace ONLY)
 * ========================================================================== */
const personalRouter = Router();
personalRouter.use(requireAuth, requireWorkspaceAccess(), requirePersonalWorkspace);
personalRouter.get('/dashboard', asyncHandler(financeCtrl.getPersonalDashboard));
v1Router.use('/personal', personalRouter);

/* ============================================================================
 * 3C. /categories (Workspace-scoped custom + system categories)
 * ========================================================================== */
const categoriesRouter = Router();
categoriesRouter.use(requireAuth, requireWorkspaceAccess());
categoriesRouter.get('/', asyncHandler(financeCtrl.listCategories));
categoriesRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createCategoryApiSchema),
  asyncHandler(financeCtrl.createCategory)
);
v1Router.use('/categories', categoriesRouter);

/* ============================================================================
 * 4. /accounts (Workspace-scoped: bank, cash, savings, credit, investment)
 * ========================================================================== */
const accountsRouter = Router();
accountsRouter.use(requireAuth, requireWorkspaceAccess());
accountsRouter.get('/', asyncHandler(financeCtrl.listAccounts));
accountsRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createAccountApiSchema),
  asyncHandler(financeCtrl.createAccount)
);
accountsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateAccountApiSchema),
  asyncHandler(financeCtrl.updateAccount)
);
accountsRouter.post(
  '/:id/archive',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.archiveAccount)
);
accountsRouter.get('/:id/transactions', asyncHandler(financeCtrl.getAccountTransactions));
v1Router.use('/accounts', accountsRouter);

/* ============================================================================
 * 5. /transactions (Income, Expense, Edit, Archive, Internal Transfers, Receipts)
 * ========================================================================== */
const transactionsRouter = Router();
transactionsRouter.use(requireAuth, requireWorkspaceAccess());
transactionsRouter.get(
  '/',
  validateQuery(listTransactionsQuerySchema),
  asyncHandler(financeCtrl.listTransactions)
);
transactionsRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createTransactionApiSchema),
  asyncHandler(financeCtrl.createTransaction)
);
transactionsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateTransactionApiSchema),
  asyncHandler(financeCtrl.updateTransaction)
);
transactionsRouter.post(
  '/transfers',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createTransferApiSchema),
  asyncHandler(financeCtrl.createTransfer)
);
transactionsRouter.post(
  '/:id/attachments',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(attachmentInputSchema),
  asyncHandler(financeCtrl.addAttachment)
);
transactionsRouter.post(
  '/:id/archive',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.voidTransaction)
);
transactionsRouter.delete(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.voidTransaction)
);
v1Router.use('/transactions', transactionsRouter);

/* ============================================================================
 * 6. /budgets
 * ========================================================================== */
const budgetsRouter = Router();
budgetsRouter.use(requireAuth, requireWorkspaceAccess());
budgetsRouter.get('/', asyncHandler(financeCtrl.listBudgets));
budgetsRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createBudgetApiSchema),
  asyncHandler(financeCtrl.createBudget)
);
budgetsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateBudgetApiSchema),
  asyncHandler(financeCtrl.updateBudget)
);
budgetsRouter.delete(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.deleteBudget)
);
v1Router.use('/budgets', budgetsRouter);

/* ============================================================================
 * 7. /goals
 * ========================================================================== */
const goalsRouter = Router();
goalsRouter.use(requireAuth, requireWorkspaceAccess());
goalsRouter.get('/', asyncHandler(financeCtrl.listGoals));
goalsRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createGoalApiSchema),
  asyncHandler(financeCtrl.createGoal)
);
goalsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateGoalApiSchema),
  asyncHandler(financeCtrl.updateGoal)
);
goalsRouter.post(
  '/:id/contribute',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(contributeGoalApiSchema),
  asyncHandler(financeCtrl.contributeGoal)
);
goalsRouter.post(
  '/:id/complete',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.completeGoal)
);
goalsRouter.post(
  '/:id/archive',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.archiveGoal)
);
v1Router.use('/goals', goalsRouter);

/* ============================================================================
 * 8. /assets
 * ========================================================================== */
const assetsRouter = Router();
assetsRouter.use(requireAuth, requireWorkspaceAccess());
assetsRouter.get('/', asyncHandler(financeCtrl.listAssets));
assetsRouter.get('/net-worth', asyncHandler(financeCtrl.getNetWorth));
assetsRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createAssetApiSchema),
  asyncHandler(financeCtrl.createAsset)
);
assetsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateAssetApiSchema),
  asyncHandler(financeCtrl.updateAsset)
);
assetsRouter.delete(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.deleteAsset)
);
v1Router.use('/assets', assetsRouter);

/* ============================================================================
 * 9. /liabilities
 * ========================================================================== */
const liabilitiesRouter = Router();
liabilitiesRouter.use(requireAuth, requireWorkspaceAccess());
liabilitiesRouter.get('/', asyncHandler(financeCtrl.listLiabilities));
liabilitiesRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createLiabilityApiSchema),
  asyncHandler(financeCtrl.createLiability)
);
liabilitiesRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateLiabilityApiSchema),
  asyncHandler(financeCtrl.updateLiability)
);
liabilitiesRouter.delete(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.deleteLiability)
);
v1Router.use('/liabilities', liabilitiesRouter);

/* ============================================================================
 * 10. /businesses (Each business has its own isolated workspace)
 * ========================================================================== */
const businessesRouter = Router();
businessesRouter.use(requireAuth);
businessesRouter.get('/', asyncHandler(authWorkspaceCtrl.listBusinesses));
businessesRouter.post(
  '/',
  validateBody(createBusinessApiSchema),
  asyncHandler(authWorkspaceCtrl.createBusiness)
);
businessesRouter.patch(
  '/current',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  validateBody(updateBusinessApiSchema),
  asyncHandler(authWorkspaceCtrl.updateBusiness)
);
businessesRouter.patch(
  '/:workspaceId',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  validateBody(updateBusinessApiSchema),
  asyncHandler(authWorkspaceCtrl.updateBusiness)
);
businessesRouter.post(
  '/:workspaceId/archive',
  requireWorkspaceAccess(['OWNER']),
  requireBusinessWorkspace,
  asyncHandler(authWorkspaceCtrl.archiveBusiness)
);
v1Router.use('/businesses', businessesRouter);

/* ============================================================================
 * 11. /customers (Business Workspace only)
 * ========================================================================== */
const customersRouter = Router();
customersRouter.use(requireAuth, requireWorkspaceAccess(), requireBusinessWorkspace);
customersRouter.get('/', asyncHandler(businessCtrl.listCustomers));
customersRouter.get('/:id/history', asyncHandler(businessCtrl.getCustomerHistory));
customersRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createCustomerApiSchema),
  asyncHandler(businessCtrl.createCustomer)
);
customersRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateCustomerApiSchema),
  asyncHandler(businessCtrl.updateCustomer)
);
v1Router.use('/customers', customersRouter);

/* ============================================================================
 * 12. /vendors (Business Workspace only)
 * ========================================================================== */
const vendorsRouter = Router();
vendorsRouter.use(requireAuth, requireWorkspaceAccess(), requireBusinessWorkspace);
vendorsRouter.get('/', asyncHandler(businessCtrl.listVendors));
vendorsRouter.get('/:id/history', asyncHandler(businessCtrl.getVendorHistory));
vendorsRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createVendorApiSchema),
  asyncHandler(businessCtrl.createVendor)
);
vendorsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateVendorApiSchema),
  asyncHandler(businessCtrl.updateVendor)
);
v1Router.use('/vendors', vendorsRouter);

/* ============================================================================
 * 13. /products (Business Workspace only)
 * ========================================================================== */
const productsRouter = Router();
productsRouter.use(requireAuth, requireWorkspaceAccess(), requireBusinessWorkspace);
productsRouter.get('/', asyncHandler(businessCtrl.listProducts));
productsRouter.post(
  '/',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(createProductApiSchema),
  asyncHandler(businessCtrl.createProduct)
);
productsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(updateProductApiSchema),
  asyncHandler(businessCtrl.updateProduct)
);
v1Router.use('/products', productsRouter);

/* ============================================================================
 * 14. /invoices (Business Workspace only)
 * ========================================================================== */
const invoicesRouter = Router();
invoicesRouter.use(requireAuth, requireWorkspaceAccess(), requireBusinessWorkspace);
invoicesRouter.get('/', asyncHandler(businessCtrl.listInvoices));
invoicesRouter.get('/:id', asyncHandler(businessCtrl.getInvoiceById));
invoicesRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createInvoiceApiSchema),
  asyncHandler(businessCtrl.createInvoice)
);
invoicesRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateInvoiceApiSchema),
  asyncHandler(businessCtrl.updateInvoice)
);
v1Router.use('/invoices', invoicesRouter);

/* ============================================================================
 * 15. /payments
 * ========================================================================== */
const paymentsRouter = Router();
paymentsRouter.use(requireAuth, requireWorkspaceAccess());
paymentsRouter.get('/', asyncHandler(businessCtrl.listPayments));
paymentsRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createPaymentApiSchema),
  asyncHandler(businessCtrl.createPayment)
);
v1Router.use('/payments', paymentsRouter);

/* ============================================================================
 * 16. /bills
 * ========================================================================== */
const billsRouter = Router();
billsRouter.use(requireAuth, requireWorkspaceAccess());
billsRouter.get('/', asyncHandler(financeCtrl.listBills));
billsRouter.post(
  '/',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(createBillApiSchema),
  asyncHandler(financeCtrl.createBill)
);
billsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateBillApiSchema),
  asyncHandler(financeCtrl.updateBill)
);
billsRouter.delete(
  '/:id',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  asyncHandler(financeCtrl.deleteBill)
);
billsRouter.post(
  '/:id/pay',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  validateBody(payBillApiSchema),
  asyncHandler(financeCtrl.payBill)
);
v1Router.use('/bills', billsRouter);

/* ============================================================================
 * 17. /analytics
 * ========================================================================== */
const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireWorkspaceAccess());
analyticsRouter.get(
  '/overview',
  validateQuery(dateRangeQuerySchema),
  asyncHandler(businessCtrl.getAnalyticsOverview)
);
v1Router.use('/analytics', analyticsRouter);

/* ============================================================================
 * 18. /reports (Strictly Separated Personal & Business Reporting + Branded Exports)
 * ========================================================================== */
const reportsRouter = Router();

// Verified ExcelJS / PDF / CSV binary renderer for validated FinTrack report payloads
reportsRouter.post(
  '/render-export',
  aiRateLimiter,
  validateBody(renderExportBodySchema),
  asyncHandler(businessCtrl.renderReportExport)
);

// Authenticated workspace-scoped routes below
reportsRouter.use(requireAuth, requireWorkspaceAccess());

// Personal Finance Reports & Analytics (Personal Workspace ONLY)
reportsRouter.get(
  '/personal/analytics',
  requirePersonalWorkspace,
  validateQuery(reportFilterQuerySchema),
  asyncHandler(businessCtrl.getPersonalAnalytics)
);
reportsRouter.get(
  '/personal/:reportType',
  requirePersonalWorkspace,
  validateQuery(reportFilterQuerySchema),
  asyncHandler(businessCtrl.getPersonalReport)
);

// Business Finance Reports & Analytics (Authorized Business Workspace ONLY)
reportsRouter.get(
  '/business/analytics',
  requireBusinessWorkspace,
  validateQuery(reportFilterQuerySchema),
  asyncHandler(businessCtrl.getBusinessAnalytics)
);
reportsRouter.get(
  '/business/:reportType',
  requireBusinessWorkspace,
  validateQuery(reportFilterQuerySchema),
  asyncHandler(businessCtrl.getBusinessReport)
);

// Branded PDF / ExcelJS (.xlsx) / CSV direct database export
reportsRouter.get(
  '/export',
  validateQuery(exportReportQuerySchema),
  asyncHandler(businessCtrl.exportWorkspaceReport)
);

// Legacy Business convenience routes (kept for backwards compatibility)
reportsRouter.get(
  '/profit-loss',
  validateQuery(profitLossQuerySchema),
  asyncHandler(businessCtrl.getProfitLossReport)
);
reportsRouter.get(
  '/cash-flow',
  requireBusinessWorkspace,
  validateQuery(dateRangeQuerySchema),
  asyncHandler(businessCtrl.getCashFlowReport)
);
reportsRouter.get(
  '/tax-gst',
  requireBusinessWorkspace,
  validateQuery(dateRangeQuerySchema),
  asyncHandler(businessCtrl.getTaxGstReport)
);
v1Router.use('/reports', reportsRouter);

/* ============================================================================
 * 19. /ai (Advanced AI Finance Intelligence — Strictly Scoped Personal & Business)
 * ========================================================================== */
const aiRouter = Router();

// Server-side AI Gateway for live workspace preview (Zod-enforced strict scope union; API keys remain server-only)
aiRouter.post(
  '/gateway/chat',
  aiRateLimiter,
  validateBody(aiGatewayChatSchema),
  asyncHandler(aiCtrl.gatewayAiChat)
);
aiRouter.post(
  '/gateway/forecast',
  aiRateLimiter,
  validateBody(aiGatewayAnalyticsSchema),
  asyncHandler(aiCtrl.gatewayForecast)
);
aiRouter.post(
  '/gateway/anomalies',
  aiRateLimiter,
  validateBody(aiGatewayAnalyticsSchema),
  asyncHandler(aiCtrl.gatewayAnomalies)
);
aiRouter.post(
  '/gateway/insights',
  aiRateLimiter,
  validateBody(aiGatewayAnalyticsSchema),
  asyncHandler(aiCtrl.gatewayInsights)
);
aiRouter.post(
  '/gateway/report',
  aiRateLimiter,
  validateBody(aiGatewayReportSchema),
  asyncHandler(aiCtrl.gatewayGenerateReport)
);

// Authenticated Personal Finance AI (Personal Workspace ONLY — ZERO Business data)
const personalAiRouter = Router();
personalAiRouter.use(requireAuth, requireWorkspaceAccess(), requirePersonalWorkspace);
personalAiRouter.post(
  '/chat',
  aiRateLimiter,
  validateBody(aiChatRequestSchema),
  asyncHandler(aiCtrl.personalAiChat)
);
personalAiRouter.get('/conversations', asyncHandler(aiCtrl.listPersonalConversations));
personalAiRouter.get('/insights', asyncHandler(aiCtrl.getPersonalInsights));
personalAiRouter.get(
  '/forecast',
  validateQuery(aiForecastQuerySchema),
  asyncHandler(aiCtrl.getPersonalForecast)
);
personalAiRouter.get('/anomalies', asyncHandler(aiCtrl.getPersonalAnomalies));
personalAiRouter.patch(
  '/anomalies/:id/review',
  validateBody(aiAnomalyReviewSchema),
  asyncHandler(aiCtrl.reviewPersonalAnomaly)
);
personalAiRouter.post(
  '/reports/generate',
  aiRateLimiter,
  validateBody(aiGenerateReportSchema),
  asyncHandler(aiCtrl.generatePersonalAiReport)
);
aiRouter.use('/personal', personalAiRouter);

// Authenticated Business Finance AI (Authorized Business Workspace ONLY — ZERO Personal or other Company data)
const businessAiRouter = Router();
businessAiRouter.use(requireAuth, requireWorkspaceAccess(), requireBusinessWorkspace);
businessAiRouter.post(
  '/chat',
  aiRateLimiter,
  validateBody(aiChatRequestSchema),
  asyncHandler(aiCtrl.businessAiChat)
);
businessAiRouter.get('/conversations', asyncHandler(aiCtrl.listBusinessConversations));
businessAiRouter.get('/insights', asyncHandler(aiCtrl.getBusinessInsights));
businessAiRouter.get(
  '/forecast',
  validateQuery(aiForecastQuerySchema),
  asyncHandler(aiCtrl.getBusinessForecast)
);
businessAiRouter.get('/anomalies', asyncHandler(aiCtrl.getBusinessAnomalies));
businessAiRouter.patch(
  '/anomalies/:id/review',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(aiAnomalyReviewSchema),
  asyncHandler(aiCtrl.reviewBusinessAnomaly)
);
businessAiRouter.post(
  '/reports/generate',
  aiRateLimiter,
  validateBody(aiGenerateReportSchema),
  asyncHandler(aiCtrl.generateBusinessAiReport)
);
aiRouter.use('/business', businessAiRouter);

v1Router.use('/ai', aiRouter);

/* ============================================================================
 * 20. /documents (AI Receipt Scanner & Private Document Management)
 * ========================================================================== */
const documentsRouter = Router();

// Short-lived HMAC-SHA256 signed binary stream (inline preview or attachment download)
documentsRouter.get('/signed/:token', asyncHandler(documentCtrl.serveSignedDocument));

// Strictly workspace-isolated live preview endpoints (X-Workspace-Scope + X-Workspace-Key verified)
const workspaceDocumentsRouter = Router();
workspaceDocumentsRouter.post(
  '/upload',
  documentUploadRateLimiter,
  aiRateLimiter,
  documentCtrl.documentUploadMiddleware,
  asyncHandler(documentCtrl.workspaceUploadDocument)
);
workspaceDocumentsRouter.get(
  '/',
  validateQuery(listDocumentsQuerySchema),
  asyncHandler(documentCtrl.workspaceListDocuments)
);
workspaceDocumentsRouter.get('/:id', asyncHandler(documentCtrl.workspaceGetDocument));
workspaceDocumentsRouter.post(
  '/:id/extract',
  aiRateLimiter,
  asyncHandler(documentCtrl.workspaceExtractDocument)
);
workspaceDocumentsRouter.patch(
  '/:id',
  validateBody(updateDocumentReviewSchema),
  asyncHandler(documentCtrl.workspaceUpdateDocumentReview)
);
workspaceDocumentsRouter.post(
  '/:id/confirm',
  validateBody(confirmDocumentSchema),
  asyncHandler(documentCtrl.workspaceConfirmDocument)
);
workspaceDocumentsRouter.post(
  '/:id/attach',
  validateBody(attachDocumentSchema),
  asyncHandler(documentCtrl.workspaceAttachDocument)
);
workspaceDocumentsRouter.post(
  '/:id/signed-url',
  validateBody(signedUrlRequestSchema),
  asyncHandler(documentCtrl.workspaceCreateSignedUrl)
);
workspaceDocumentsRouter.post(
  '/:id/archive',
  validateBody(archiveDocumentSchema),
  asyncHandler(documentCtrl.workspaceArchiveDocument)
);
documentsRouter.use('/workspace', workspaceDocumentsRouter);

// Authenticated Prisma MySQL Document Vault & Receipt Scanner (verified workspace ownership)
const authDocumentsRouter = Router();
authDocumentsRouter.use(requireAuth, requireWorkspaceAccess());
authDocumentsRouter.post(
  '/upload',
  documentUploadRateLimiter,
  aiRateLimiter,
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  documentCtrl.documentUploadMiddleware,
  asyncHandler(documentCtrl.uploadAuthDocument)
);
authDocumentsRouter.get(
  '/',
  validateQuery(listDocumentsQuerySchema),
  asyncHandler(documentCtrl.listAuthDocuments)
);
authDocumentsRouter.get('/:id', asyncHandler(documentCtrl.getAuthDocument));
authDocumentsRouter.post(
  '/:id/extract',
  aiRateLimiter,
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  asyncHandler(documentCtrl.extractAuthDocument)
);
authDocumentsRouter.patch(
  '/:id',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(updateDocumentReviewSchema),
  asyncHandler(documentCtrl.updateAuthDocumentReview)
);
authDocumentsRouter.post(
  '/:id/confirm',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(confirmDocumentSchema),
  asyncHandler(documentCtrl.confirmAuthDocument)
);
authDocumentsRouter.post(
  '/:id/attach',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(attachDocumentSchema),
  asyncHandler(documentCtrl.attachAuthDocument)
);
authDocumentsRouter.post(
  '/:id/signed-url',
  validateBody(signedUrlRequestSchema),
  asyncHandler(documentCtrl.createAuthSignedUrl)
);
authDocumentsRouter.post(
  '/:id/archive',
  requireWorkspaceAccess([...ACCOUNTING_WRITE_ROLES]),
  validateBody(archiveDocumentSchema),
  asyncHandler(documentCtrl.archiveAuthDocument)
);
documentsRouter.use('/', authDocumentsRouter);

v1Router.use('/documents', documentsRouter);

/* ============================================================================
 * 21. /notifications
 * ========================================================================== */
const notificationsRouter = Router();
notificationsRouter.use(requireAuth);
notificationsRouter.get('/', asyncHandler(authWorkspaceCtrl.listNotifications));
notificationsRouter.get(
  '/preferences',
  requireWorkspaceAccess(),
  asyncHandler(systemCtrl.authGetNotificationPreferences)
);
notificationsRouter.put(
  '/preferences',
  requireWorkspaceAccess(),
  validateBody(notificationPreferencesSchema),
  asyncHandler(systemCtrl.authUpdateNotificationPreferences)
);
notificationsRouter.patch('/:id/read', asyncHandler(authWorkspaceCtrl.markNotificationRead));
notificationsRouter.post('/read-all', asyncHandler(authWorkspaceCtrl.markAllNotificationsRead));
v1Router.use('/notifications', notificationsRouter);

/* ============================================================================
 * 22. /system (Notifications, Settings, Audit Logs, Sessions, Help & Support)
 * ========================================================================== */
const systemRouter = Router();

// Safe application metadata & security posture (no secrets exposed)
systemRouter.get('/app-info', asyncHandler(systemCtrl.getApplicationInfo));

// Strictly workspace-isolated live endpoints (X-Workspace-Scope + X-Workspace-Key verified)
const wsSystemRouter = Router();
wsSystemRouter.get('/notifications', asyncHandler(systemCtrl.workspaceListNotifications));
wsSystemRouter.post(
  '/notifications/sync',
  validateBody(syncNotificationsBodySchema),
  asyncHandler(systemCtrl.workspaceSyncNotifications)
);
wsSystemRouter.patch(
  '/notifications/:id/read',
  asyncHandler(systemCtrl.workspaceMarkNotificationRead)
);
wsSystemRouter.post(
  '/notifications/read-all',
  asyncHandler(systemCtrl.workspaceMarkAllNotificationsRead)
);
wsSystemRouter.put(
  '/notifications/preferences',
  validateBody(notificationPreferencesSchema),
  asyncHandler(systemCtrl.workspaceUpdateNotificationPreferences)
);

wsSystemRouter.get('/personal-settings', asyncHandler(systemCtrl.workspaceGetPersonalSettings));
wsSystemRouter.put(
  '/personal-settings',
  validateBody(personalSettingsUpdateSchema),
  asyncHandler(systemCtrl.workspaceUpdatePersonalSettings)
);
wsSystemRouter.post(
  '/change-password',
  passwordRecoveryRateLimiter,
  validateBody(workspaceChangePasswordSchema),
  asyncHandler(systemCtrl.workspaceChangePassword)
);

wsSystemRouter.get('/business-settings', asyncHandler(systemCtrl.workspaceGetBusinessSettings));
wsSystemRouter.put(
  '/business-settings',
  validateBody(businessSettingsUpdateSchema),
  asyncHandler(systemCtrl.workspaceUpdateBusinessSettings)
);

wsSystemRouter.get('/sessions', asyncHandler(systemCtrl.workspaceListSessions));
wsSystemRouter.delete('/sessions/:sessionId', asyncHandler(systemCtrl.workspaceRevokeSession));
wsSystemRouter.post(
  '/sessions/revoke-others',
  asyncHandler(systemCtrl.workspaceRevokeOtherSessions)
);

wsSystemRouter.get(
  '/audit-logs',
  validateQuery(listAuditLogsQuerySchema),
  asyncHandler(systemCtrl.workspaceListAuditLogs)
);
wsSystemRouter.post(
  '/audit-logs',
  validateBody(recordAuditEventSchema),
  asyncHandler(systemCtrl.workspaceRecordAuditLog)
);

wsSystemRouter.get('/support-tickets', asyncHandler(systemCtrl.workspaceListSupportTickets));
wsSystemRouter.post(
  '/support-tickets',
  validateBody(createSupportTicketSchema),
  asyncHandler(systemCtrl.workspaceCreateSupportTicket)
);

systemRouter.use('/workspace', wsSystemRouter);

// Authenticated Prisma MySQL system routes (enforces requireAuth + requireWorkspaceAccess + RBAC)
const authSystemRouter = Router();
authSystemRouter.use(requireAuth, requireWorkspaceAccess());
authSystemRouter.get(
  '/audit-logs',
  validateQuery(listAuditLogsQuerySchema),
  asyncHandler(systemCtrl.authListAuditLogs)
);
authSystemRouter.get(
  '/business-settings',
  requireBusinessWorkspace,
  asyncHandler(systemCtrl.authGetBusinessInvoiceSettings)
);
authSystemRouter.put(
  '/business-settings',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  validateBody(businessSettingsUpdateSchema),
  asyncHandler(systemCtrl.authUpdateBusinessInvoiceSettings)
);
authSystemRouter.get('/support-tickets', asyncHandler(systemCtrl.authListSupportTickets));
authSystemRouter.post(
  '/support-tickets',
  validateBody(createSupportTicketSchema),
  asyncHandler(systemCtrl.authCreateSupportTicket)
);
systemRouter.post('/reminders/run', asyncHandler(systemCtrl.runCronReminders));

authSystemRouter.get(
  '/business-export',
  requireWorkspaceAccess([...ADMIN_WRITE_ROLES]),
  requireBusinessWorkspace,
  asyncHandler(systemCtrl.authExportBusinessData)
);
authSystemRouter.get(
  '/notification-preferences',
  asyncHandler(systemCtrl.authGetNotificationPreferences)
);
authSystemRouter.put(
  '/notification-preferences',
  validateBody(notificationPreferencesSchema),
  asyncHandler(systemCtrl.authUpdateNotificationPreferences)
);
authSystemRouter.get(
  '/reconciliation',
  asyncHandler(systemCtrl.authGetReconciliationAudit)
);
systemRouter.use('/', authSystemRouter);

v1Router.use('/system', systemRouter);



