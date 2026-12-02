# FinTrack — Personal & Multi-Business Finance Platform

FinTrack is a full-stack financial management platform that keeps **Personal Finance** and **multiple isolated Business Workspaces** strictly separated across UI state, REST APIs, database queries, document storage, notifications, audit logs, and AI financial intelligence.

---

## Architecture & Tech Stack

| Layer | Technology | Location |
|---|---|---|
| **Web Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide | `src/`, `apps/web/src/` |
| **Backend REST API** | Node.js, Express.js, TypeScript, Zod, Argon2id, Multer, ExcelJS, jsPDF | `server.ts`, `apps/api/src/` |
| **Database & ORM** | MySQL 8+ (`fintrack_db`), Prisma ORM (`DECIMAL(19,4)` ledger precision) | `apps/api/prisma/schema.prisma` |
| **AI Intelligence** | Google Gemini API (`@google/genai`, server-side only) | `apps/api/src/services/geminiFinanceService.ts`, `receiptExtractionService.ts` |
| **Analytics Microservice** | Python FastAPI, Pydantic, Pandas, NumPy, Scikit-learn | `services/ai-analytics/` |

> **Note on Frontend Runtime**: The web application is built with **React 19 + TypeScript + Vite** (ready for static/SPA hosting on **Vercel** via `vercel.json`) and communicates with the Express REST API via `/api/v1` (same-origin) or `VITE_API_BASE_URL` (split Vercel + Railway deployment).

---

## Core Modules

- **Authentication & Multi-Workspace RBAC**: Registration, login, Argon2id password hashing, HTTP-only `Secure; SameSite=None; Partitioned` cookies, session management & revocation, email verification/reset flows, Personal workspace default, multiple Business workspaces, and role-based permissions (`OWNER`, `ADMIN`, `ACCOUNTANT`, `EMPLOYEE`).
- **Personal Finance**: Personal Dashboard, Accounts, Income/Expense/Transfer ledger (transfers excluded from income/expenses), Monthly Budgets & threshold alerts, Savings Goals, Assets & Liabilities (Net Worth), and Upcoming Bills with duplicate-payment protection.
- **Business Finance**: Company switcher & creation, Business Accounts, Business Ledger & Internal Transfers, Customers, Vendors, Products/Services, Invoices with line-item tax/discount reconciliation, Partial & Full Payments, and Business Profit & Loss.
- **Financial Reports & Exports**: 8 Personal + 10 Business reports with strict workspace partitioning and branded PDF (`jsPDF`), Excel (`.xlsx` via `ExcelJS`), and CSV exports.
- **AI Financial Assistants & Analytics**: Separate Personal and Business Gemini assistants with controlled tool execution, cash flow forecasting (Python FastAPI microservice with statistical fallback), and transaction anomaly detection & review.
- **AI Receipt Scanner & Document Vault**: Multipart upload with magic-byte verification, private confined storage outside webroot, HMAC-SHA256 temporary signed preview/download links, Gemini OCR extraction (`UPLOADED -> PROCESSING -> REVIEW_REQUIRED -> CONFIRMED | FAILED`), manual review edits, attachment to transactions/invoices, and archive controls.
- **System Modules**: Workspace-isolated Notifications & preferences, Personal Settings, Business & Invoice Settings, Team & Role management, Security Audit Logs with automated sensitive-field redaction, and Help & Support tickets.

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your values (never commit `.env` to Git):

| Variable | Required | Target Service | Purpose |
|---|---|---|---|
| `DATABASE_URL` | Yes (for MySQL) | Express API | MySQL connection string (`mysql://user:pass@host:3306/fintrack_db`) |
| `GEMINI_API_KEY` | Yes (for AI chat & OCR) | Express API | Server-side Google Gemini API key (never exposed to browser) |
| `SESSION_SIGNING_SECRET` | Yes (production) | Express API | 64-char random hex secret for signing cookies & temporary document links |
| `SESSION_TTL_HOURS` | No (default `168`) | Express API | Session cookie/database lifetime in hours |
| `APP_URL` | Yes (production) | Express API | Public origin of the web app |
| `CORS_ALLOWED_ORIGINS` | Yes (split deploy) | Express API | Comma-separated allowed frontend origins (e.g. `https://fintrack.vercel.app`) |
| `API_PORT` / `PORT` | No (default `4000`) | Express API | Listening port for standalone API server (`server.ts` defaults to `3000`) |
| `VITE_API_BASE_URL` | Split deploy only | Frontend (Vercel) | Public URL of Railway Express API (leave blank for same-origin mode) |
| `AI_ANALYTICS_SERVICE_URL` | Optional | Express API | Internal/deployed URL of the Python FastAPI analytics service |
| `AI_ANALYTICS_SERVICE_KEY` | Optional | Express API & FastAPI | Shared internal bearer key (`X-Internal-Service-Key`) between Node and FastAPI |
| `DOCUMENT_STORAGE_DRIVER` | No (default `local`) | Express API | `local` (confined folder outside webroot) or `s3` |
| `DOCUMENT_STORAGE_DIR` | No | Express API | Private local directory (`private_storage/documents`) |
| `DOCUMENT_SIGNED_URL_TTL_SECONDS` | No (default `300`) | Express API | Temporary signed download link lifetime in seconds |
| `DOCUMENT_S3_*` | If `driver=s3` | Express API | `BUCKET`, `REGION`, `ENDPOINT`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` |

---

## Local Development Setup

### 1. Prerequisites
- Node.js 20+ and npm
- MySQL 8.0+ (for live database persistence)
- Python 3.11+ (optional, for running the FastAPI analytics microservice locally)

### 2. Install & Configure
```bash
git clone <your-repo-url>
cd fintrack
cp .env.example .env
# Edit .env with your MySQL DATABASE_URL, GEMINI_API_KEY, and SESSION_SIGNING_SECRET
npm install
```

### 3. Database Migration & Seed (MySQL)
```bash
# Validate Prisma schema
npm run db:validate

# Generate Prisma Client
npm run db:generate

# Run migrations against your MySQL database (fintrack_db)
npm run db:migrate

# (Optional) Seed sample development data
npm run db:seed
```

### 4. Start the Application
```bash
# Full-stack dev server (Frontend + Express API v1 on http://localhost:3000)
npm run dev
```

### 5. Optional: Start the Python FastAPI Analytics Service
```bash
cd services/ai-analytics
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export AI_ANALYTICS_SERVICE_KEY="your-matching-shared-secret"
uvicorn main:app --host 0.0.0.0 --port 8000
```

---

## Running Tests & Quality Checks

```bash
# TypeScript typecheck
npm run lint

# Production frontend bundle
npm run build

# Unit & security/financial validation test suite
npm run test:unit

# Backend API integration test suite
npm run test:integration

# Full Node.js test suite
npm test

# Python FastAPI analytics tests (inside services/ai-analytics venv)
python3 -m unittest services/ai-analytics/test_analytics_engine.py
```

---

## Production Deployment Guide

### 1. Provision Production MySQL Database
Create a managed MySQL 8 database named `fintrack_db` (Railway MySQL, PlanetScale, AWS RDS, or Cloud SQL) and copy its `mysql://...` connection string into `DATABASE_URL`.

### 2. Deploy Express API to Railway
1. Connect this GitHub repository to a new **Railway** service.
2. Railway automatically reads `/railway.json`:
   - Build: `npm ci && npm run db:generate`
   - Start: `npm run db:deploy && npm run start:api`
   - Healthcheck: `GET /api/v1/health`
3. Configure Railway environment variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=mysql://...`
   - `GEMINI_API_KEY=...`
   - `SESSION_SIGNING_SECRET=<64-char random hex>`
   - `CORS_ALLOWED_ORIGINS=https://<your-vercel-domain>`
   - `APP_URL=https://<your-vercel-domain>`
   - `AI_ANALYTICS_SERVICE_URL=https://<your-fastapi-service-url>`
   - `AI_ANALYTICS_SERVICE_KEY=<shared secret>`
   - `DOCUMENT_STORAGE_DRIVER=local` (attach a Railway persistent volume at `/app/private_storage`) or configure S3-compatible object storage variables.

### 3. Deploy Python FastAPI AI Analytics Service to Railway (or Render / Cloud Run)
1. Create a second service pointing to the repository with Root Directory set to `services/ai-analytics`.
2. Railway uses `services/ai-analytics/railway.json` and `services/ai-analytics/Dockerfile`.
3. Set `AI_ANALYTICS_SERVICE_KEY` to match the Express API service and verify `GET /health`.

### 4. Deploy Frontend to Vercel
1. Import the GitHub repository in **Vercel** (root directory `/`).
2. Vercel reads `/vercel.json` (`vite` framework, `npm run build`, output `dist`, SPA rewrites, and security headers).
3. Set the Vercel environment variable:
   - `VITE_API_BASE_URL=https://<your-railway-api-domain>`
4. Redeploy and confirm `CORS_ALLOWED_ORIGINS` on Railway matches the final Vercel URL exactly (no trailing slash).
