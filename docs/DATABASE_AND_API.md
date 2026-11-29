# FinTrack Backend & MySQL Database Infrastructure (`fintrack_db`)

## Database Architecture (MySQL + Prisma ORM)

- **Database Name**: `fintrack_db`
- **ORM**: Prisma (`apps/api/prisma/schema.prisma`)
- **Primary Keys**: `BIGINT UNSIGNED AUTO_INCREMENT`
- **Monetary Precision**: `DECIMAL(19, 4)` across all balances, transactions, transfers, budgets, goals, assets, liabilities, bills, invoices, and payments
- **Workspace Isolation**: Every financial, business, and AI table carries a foreign-key `workspace_id`, separating `PERSONAL` and `BUSINESS` workspaces. Each company row in `businesses` holds a unique `workspace_id`.
- **Internal Transfers**: Stored in `transfers` and linked to paired `transactions` rows with `type = 'TRANSFER'` and `is_internal_transfer = true`. Analytics, cash flow, budgets, and Profit & Loss reports exclude internal transfers so they never inflate income or expenses.
- **Transactional Integrity**: Multi-record financial mutations (transactions, internal transfers, goal contributions, bill payments, invoice creation, payment settlements) execute inside `prisma.$transaction(...)`.

### Tables (32 Normalized Tables)

- **User Management**: `users`, `user_profiles`
- **Workspace Management**: `workspaces`, `workspace_members`, `workspace_invitations`
- **Finance**: `accounts`, `categories`, `transactions`, `transaction_attachments`, `transfers`, `budgets`, `savings_goals`, `assets`, `liabilities`, `bills`
- **Business Management**: `businesses`, `customers`, `vendors`, `products`, `invoices`, `invoice_items`, `payments`
- **AI Management**: `ai_conversations`, `ai_messages`, `ai_insights`, `forecasts`, `anomaly_alerts`, `receipt_documents`
- **System**: `notifications`, `audit_logs`, `user_sessions`, `settings`

## REST API Base Path (`/api/v1`)

| Module | Endpoints | Guard |
| --- | --- | --- |
| `/api/v1/health` | `GET /` | Public |
| `/api/v1/auth` | `POST /register`, `POST /login`, `POST /logout`, `GET /me` | Public / Bearer |
| `/api/v1/users` | `GET /me`, `PATCH /me` | Bearer |
| `/api/v1/workspaces` | `GET /`, `POST /`, `GET /:workspaceId/members`, `POST /:workspaceId/invitations` | Bearer + Membership |
| `/api/v1/accounts` | `GET /`, `POST /`, `PATCH /:id` | Bearer + `X-Workspace-Id` |
| `/api/v1/transactions` | `GET /`, `POST /`, `POST /transfers`, `POST /:id/attachments`, `DELETE /:id` | Bearer + `X-Workspace-Id` |
| `/api/v1/budgets` | `GET /`, `POST /`, `DELETE /:id` | Bearer + `X-Workspace-Id` |
| `/api/v1/goals` | `GET /`, `POST /`, `POST /:id/contribute` | Bearer + `X-Workspace-Id` |
| `/api/v1/assets` | `GET /`, `POST /`, `DELETE /:id` | Bearer + `X-Workspace-Id` |
| `/api/v1/liabilities` | `GET /`, `POST /`, `DELETE /:id` | Bearer + `X-Workspace-Id` |
| `/api/v1/businesses` | `GET /`, `POST /`, `PATCH /current` | Bearer / Business Workspace |
| `/api/v1/customers` | `GET /`, `POST /` | Bearer + Business Workspace |
| `/api/v1/vendors` | `GET /`, `POST /` | Bearer + Business Workspace |
| `/api/v1/products` | `GET /`, `POST /` | Bearer + Business Workspace |
| `/api/v1/invoices` | `GET /`, `POST /` | Bearer + Business Workspace |
| `/api/v1/payments` | `GET /`, `POST /` | Bearer + `X-Workspace-Id` |
| `/api/v1/bills` | `GET /`, `POST /`, `POST /:id/pay` | Bearer + `X-Workspace-Id` |
| `/api/v1/analytics` | `GET /overview` | Bearer + `X-Workspace-Id` |
| `/api/v1/reports` | `GET /profit-loss`, `GET /tax-gst` | Bearer + `X-Workspace-Id` |
| `/api/v1/notifications` | `GET /`, `PATCH /:id/read`, `POST /read-all` | Bearer |

## MySQL Setup & Migration Commands

1. Create the MySQL database:
   ```sql
   CREATE DATABASE fintrack_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Copy `.env.example` to `.env` and set your real `DATABASE_URL`:
   ```bash
   cp .env.example .env
   # Edit DATABASE_URL="mysql://<user>:<password>@<host>:3306/fintrack_db"
   ```
3. Generate Prisma Client and apply migrations:
   ```bash
   npm run db:generate
   npm run db:deploy
   ```
   *(For local development iterations, use `npm run db:migrate`.)*
4. Optional starter seed (requires setting `FINTRACK_SEED_PASSWORD` in your local environment):
   ```bash
   FINTRACK_SEED_PASSWORD="YourStrongLocalPassword" npm run db:seed
   ```
