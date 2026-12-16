# FinTrack v2.4.0 — Personal & Multi-Business Finance Platform

FinTrack is a full-stack financial management platform that keeps **Personal Finance** and **multiple isolated Business Workspaces** strictly separated across UI state, REST APIs, database queries, private document storage, notifications, audit logs, and AI financial intelligence.

For the complete step-by-step zero-cost cloud deployment walkthrough (including TiDB Cloud Starter setup, strict TLS verification, Supabase Storage Free Plan, Render Blueprint, Vercel Hobby, backups, and troubleshooting), see **[`docs/FINAL_DEPLOYMENT_GUIDE.md`](./docs/FINAL_DEPLOYMENT_GUIDE.md)**.

---

## Architecture & Zero-Cost Free-Tier Stack

| Layer | Technology | Target Platform | Location |
|---|---|---|---|
| **Web Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide | **Vercel Hobby** (`vercel.json`, personal/non-commercial) | `src/`, `apps/web/src/` |
| **Backend REST API** | Node.js 22, Express.js, TypeScript (`tsx`), Zod, Argon2id, Multer, AWS S3 SDK, ExcelJS, jsPDF | **Render Free Web Service** (`render.yaml`) | `server.ts`, `apps/api/src/` |
| **AI Analytics Microservice** | Python 3.11, FastAPI, Pydantic, Pandas, NumPy, Scikit-learn | **Render Free Docker Web Service** (`render.yaml`) | `services/ai-analytics/` |
| **Primary Database** | MySQL 8.0-compatible (`DECIMAL(19,4)` monetary precision), Prisma ORM (`provider = "mysql"`) | **TiDB Cloud Starter** (5 GiB storage, 50M RU/month, mandatory strict TLS on port `4000`) | `apps/api/prisma/schema.prisma` |
| **Private Document Storage** | Supabase Storage (S3-compatible private bucket, `forcePathStyle: true`) + HMAC-SHA256 temporary signed links | **Supabase Storage Free Plan** (1 GB storage, 5 GB egress, no credit card required) | `apps/api/src/services/privateDocumentStorage.ts` |
| **AI Intelligence & OCR** | Google Gemini API (`@google/genai`, `gemini-4-hydrogen`, server-side only) | **Google Gemini API Free Tier** | `apps/api/src/services/geminiClient.ts`, `receiptScannerService.ts` |
| **CI/CD** | Automated lint, build, security audit, unit/integration tests, isolated MySQL 8.4 + TiDB migration checks, Python pytest, Docker build | **GitHub Actions** (`.github/workflows/ci.yml`) | `.github/workflows/ci.yml` |

---

## Core Modules

- **Authentication & Multi-Workspace RBAC**: Registration, login, Argon2id password hashing, HTTP-only `Secure; SameSite=None; Partitioned` cookies, CSRF protection on cookie-authenticated mutations, session management & revocation, Personal Finance default workspace, multiple Business workspaces, and role hierarchy (`OWNER`, `ADMIN`, `ACCOUNTANT`, `EMPLOYEE`).
- **Personal Finance**: Personal Dashboard, Accounts, Income/Expense/Transfer ledger (transfers strictly excluded from income/expenses), Monthly Budgets & threshold alerts, Savings Goals, Assets & Liabilities (Net Worth), and Upcoming Bills with duplicate-payment protection.
- **Business Finance**: Multi-company switcher & creation, Business Accounts, Business Ledger & Internal Transfers, Customers, Vendors, Products/Services, Invoices with line-item tax/discount reconciliation, Partial & Full Payments with overpayment guards, and Business Profit & Loss.
- **Financial Reports & Exports**: 8 Personal + 10 Business reports strictly partitioned by workspace, with branded PDF (`jsPDF`), Excel (`.xlsx` via `ExcelJS`), and CSV exports (with spreadsheet formula-injection sanitization).
- **AI Financial Assistants & Analytics**: Separate Personal and Business Gemini assistants with controlled tool execution, cash flow forecasting (Python FastAPI service with bounded cold-start retry + deterministic statistical parity engine), and transaction anomaly detection & review.
- **AI Receipt Scanner & Document Vault**: Multipart upload with magic-byte validation & rate limiting, private Supabase Storage (S3-compatible) / backward-compatible R2 / confined local dev storage, HMAC-SHA256 temporary signed preview/download links, Gemini OCR extraction (`UPLOADED -> PROCESSING -> REVIEW_REQUIRED -> CONFIRMED | FAILED`), manual review edits, attachment to transactions/invoices, and archive controls.
- **System Modules**: Workspace-isolated Notifications & preferences, Personal Settings, Business & Invoice Settings, Team & Role management, Security Audit Logs with automated sensitive-field redaction, and Help & Support tickets.

---

## Environment Variables

Copy `.env.example` to `.env` for local development. **Never commit `.env` or real secrets to Git.**

| Variable | Platform(s) | Provisioning | Purpose |
|---|---|---|---|
| `VITE_API_BASE_URL` | **Vercel** | Manual | Public HTTPS origin of Render Express API (e.g. `https://fintrack-api.onrender.com`, no trailing slash) |
| `NODE_ENV` | **Render API** | Fixed (`production`) | Production runtime mode |
| `NODE_VERSION` | **Render API** | Fixed (`22.14.0`) | Pinned Node.js LTS runtime |
| `NODE_OPTIONS` | **Render API** | Fixed (`--max-old-space-size=384`) | Keeps Node heap safely inside Render Free 512 MB RAM |
| `DATABASE_URL` | **Render API** | Manual secret | TiDB Cloud Starter MySQL URI (`mysql://<prefix>.root:<encoded_pass>@gateway01.<region>.prod.aws.tidbcloud.com:4000/fintrack_db?sslaccept=strict`) |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | **Render API** | Fixed (`true`) | Strict TLS certificate validation is enforced; `false` is rejected |
| `DATABASE_SSL_CA_CERT` | **Render API** | Optional | Custom PEM CA certificate (escaped `\n` or base64); **not required** for TiDB Cloud Starter on Render Linux (system ISRG Root X1 CA bundle is auto-attached) |
| `DATABASE_SSL_CA_PATH` | **Render API** | Optional | Custom CA file path (e.g. `/etc/secrets/tidb-ca.pem`); optional for TiDB Cloud Starter |
| `DATABASE_CONNECTION_LIMIT` | **Render API** | Fixed (`5`) | Conservative Prisma pool size for Render Free + TiDB Cloud Starter |
| `RUN_MIGRATIONS_ON_START` | **Render API** | Toggle (`true` → `false`) | Runs idempotent `prisma migrate deploy` on initial deploy; set `false` afterward for faster cold starts |
| `GEMINI_API_KEY` | **Render API** | Manual secret | Server-side Google Gemini API key (never exposed to Vercel/browser) |
| `GEMINI_TIMEOUT_MS` | **Render API** | Fixed (`25000`) | Bounded Gemini chat/assistant request timeout in ms (3000–60000) |
| `GEMINI_OCR_TIMEOUT_MS` | **Render API** | Fixed (`90000`) | Dedicated multimodal PDF/image receipt OCR timeout in ms (10000–120000; separate from FastAPI) |
| `GEMINI_MODEL` / `GEMINI_OCR_MODEL` | **Render API** | Optional (`gemini-4-hydrogen`) | Optional server-side model overrides (deprecated 1.5/2.0 models rejected) |
| `SESSION_SIGNING_SECRET` | **Render API** | Auto-generated | 64-char random hex secret (`render.yaml` `generateValue: true`) |
| `DOCUMENT_SIGNING_SECRET` | **Render API** | Auto-generated | 64-char random hex secret for HMAC-SHA256 temporary document links |
| `SESSION_TTL_HOURS` | **Render API** | Fixed (`168`) | Session cookie & database TTL in hours (7 days) |
| `APP_URL` | **Render API** | Manual | Exact Vercel frontend HTTPS origin (no trailing slash) |
| `CORS_ALLOWED_ORIGINS` | **Render API** | Manual | Comma-separated allowed frontend HTTPS origins for credentialed CORS & CSRF |
| `DOCUMENT_STORAGE_DRIVER` | **Render API** | Fixed (`supabase`) | `supabase` (Supabase Storage Free Plan S3 API) in production; `r2`/`s3` supported; `local` in dev only |
| `DOCUMENT_S3_BUCKET` | **Render API** | Fixed (`fintrack-documents`) | Private Supabase Storage bucket name (Public bucket toggle OFF) |
| `DOCUMENT_S3_REGION` | **Render API** | Fixed (`ap-southeast-1`) | Supabase project region (e.g. `ap-southeast-1` for Singapore; `auto` only for Cloudflare R2) |
| `DOCUMENT_S3_ENDPOINT` | **Render API** | Manual | `https://<SUPABASE_PROJECT_REF>.storage.supabase.co/storage/v1/s3` |
| `DOCUMENT_S3_FORCE_PATH_STYLE` | **Render API** | Fixed (`true`) | Path-style addressing (`true` required for Supabase Storage S3) |
| `DOCUMENT_S3_ACCESS_KEY_ID` | **Render API** | Manual secret | Supabase Storage S3 Access Key ID (server-side only) |
| `DOCUMENT_S3_SECRET_ACCESS_KEY` | **Render API** | Manual secret | Supabase Storage S3 Secret Access Key (server-side only) |
| `DOCUMENT_S3_PREFIX` | **Render API** | Fixed (`documents`) | Object key prefix inside private bucket |
| `DOCUMENT_MAX_FILE_SIZE_MB` | **Render API** | Fixed (`10`) | Maximum individual file upload size in MB (1–50; recommended `10`) |
| `DOCUMENT_SIGNED_URL_TTL_SECONDS` | **Render API** | Fixed (`300`) | Signed temporary download link TTL (30–900s) |
| `AI_ANALYTICS_SERVICE_URL` | **Render API** | Manual | Public HTTPS URL of Render FastAPI service (`https://fintrack-ai-analytics.onrender.com`) |
| `AI_ANALYTICS_SERVICE_KEY` | **Render API + FastAPI** | **Match both services** | Shared secret sent via `X-FinTrack-Service-Key` (`openssl rand -hex 32`) |
| `AI_ANALYTICS_TIMEOUT_MS` | **Render API** | Fixed (`15000`) | Per-attempt FastAPI timeout with bounded retry for Render Free cold starts |

> **Render Port Note**: Do **not** set `API_PORT` on Render. Render injects `PORT` dynamically, and both Express (`apps/api/src/server.ts`) and FastAPI (`services/ai-analytics/Dockerfile`) bind `0.0.0.0` on `PORT`.

---

## Local Development Setup

```bash
git clone <your-repo-url>
cd fintrack
cp .env.example .env
npm ci
npm run db:validate
npm run db:generate
npm run db:deploy   # applies existing MySQL / TiDB migrations safely
npm run dev         # Frontend + Express API v1 on http://localhost:3000
```

Optional local Python FastAPI Analytics Service:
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
npm run lint              # TypeScript typecheck (tsc --noEmit)
npm run build             # Production Vite frontend build (dist/)
npm run db:validate       # Prisma MySQL schema validation
npm audit --omit=dev      # Production dependency security audit
npm run test:unit         # Unit, security, TiDB/MySQL TLS & DDL, Supabase/R2 S3, and financial math tests
npm run test:integration  # Full Express API v1 integration suites
npm test                  # All unit + integration suites
```

Python FastAPI tests (inside `services/ai-analytics` venv or GitHub Actions CI):
```bash
cd services/ai-analytics
python3 -m py_compile main.py models.py analytics_engine.py test_analytics_engine.py
pytest -v test_analytics_engine.py
```

---

## Deployment Summary (Quick Order)

See **[`docs/FINAL_DEPLOYMENT_GUIDE.md`](./docs/FINAL_DEPLOYMENT_GUIDE.md)** for full step-by-step instructions, strict TLS setup, backups, and troubleshooting.

1. **GitHub**: Sync repository and confirm `.github/workflows/ci.yml` passes across all four jobs (Web & API + security audit, Isolated MySQL 8.4 LTS migrations, Isolated TiDB migrations, and Python FastAPI + Docker build).
2. **TiDB Cloud Starter**: Create a free TiDB Cloud Starter cluster (choose region closest to Render), create database `fintrack_db`, create a least-privilege application SQL user (or scoped password), restrict IP access if desired, and copy the Prisma MySQL connection URI (port `4000`, `?sslaccept=strict`).
3. **Supabase Storage Free Plan**: Create project `fintrack-storage` (Singapore `ap-southeast-1`, no credit card required), create **private** bucket `fintrack-documents` (Public OFF), and generate S3 Access Keys in **Project Settings → Storage → S3 Access Keys** (used exclusively for object storage).
4. **Google Gemini API**: Generate free-tier API key from Google AI Studio (server-side only).
5. **Render Blueprint (`render.yaml`)**: Deploy `fintrack-ai-analytics` (Docker Free) and `fintrack-api` (Node Free), verify `/health`, `/api/v1/health`, and `/api/v1/ready`, then flip `RUN_MIGRATIONS_ON_START=false` for fast cold starts.
6. **Vercel Hobby (`vercel.json`)**: Deploy frontend with `VITE_API_BASE_URL=https://<your-fintrack-api>.onrender.com`, then set `APP_URL` and `CORS_ALLOWED_ORIGINS` on Render to your exact Vercel HTTPS URL.

---

## Optional Alternative Platforms Preserved

- **Cloudflare R2 & Generic S3**: Backward compatible via `DOCUMENT_STORAGE_DRIVER=r2` (with `DOCUMENT_S3_REGION=auto`) or `DOCUMENT_STORAGE_DRIVER=s3` without changing application code.
- **Standard MySQL 8.0 / 8.4 & Aiven MySQL**: Supported out-of-the-box by `apps/api/src/config/env.ts` and `apps/api/scripts/prismaDeploy.ts` via `DATABASE_URL` + optional `DATABASE_SSL_CA_CERT` / `DATABASE_SSL_CA_PATH`.
- **Railway**: `/railway.json` and `/services/ai-analytics/railway.json` remain intact for future flexibility.
