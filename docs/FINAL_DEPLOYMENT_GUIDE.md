# FinTrack v2.4.0 — Final Zero-Cost Cloud Deployment Guide (TiDB Cloud Starter + Supabase Storage)

This guide walks step-by-step through deploying **FinTrack v2.4.0** end-to-end on **$0/month free-tier cloud infrastructure** with **zero mandatory credit card registration** using **TiDB Cloud Starter** (MySQL 8.0-compatible), **Supabase Storage Free Plan** (object storage only), **Render Free**, **Vercel Hobby**, and **Google Gemini API**.

---

## Architecture Overview

| Layer | Platform | Free-Tier Plan | Notes |
|---|---|---|---|
| **Source & CI/CD** | GitHub + GitHub Actions | Free (public/private within free minutes) | Automated lint, build, `npm audit`, unit/integration tests, isolated MySQL 8.4 + TiDB migration checks, Python pytest, Docker build |
| **Frontend SPA** | Vercel | Hobby (Personal / non-commercial use only) | React + Vite + TypeScript served from `dist/` via `vercel.json` |
| **REST API Backend** | Render | Free Web Service (Node.js 22) | Express + Prisma MySQL + Argon2id + Gemini SDK + AWS S3 SDK (`/api/v1/health`, `/api/v1/ready`) |
| **AI Analytics Service** | Render | Free Docker Web Service (Python 3.11) | FastAPI + Pandas + NumPy + Scikit-learn (`/health`, shared `X-FinTrack-Service-Key`) |
| **Primary Database** | TiDB Cloud | **TiDB Cloud Starter** (MySQL 8.0-compatible) | 5 GiB row storage + 5 GiB columnar storage + 50M Request Units/month free; direct public TLS endpoint on port `4000` (ISRG Root X1 CA, no NLB or bastion needed) |
| **Private File Storage** | Supabase Storage | **Free Plan** (1 GB storage, 5 GB egress, no credit card) | Private bucket `fintrack-documents` via S3-compatible API (`forcePathStyle: true`); used exclusively for document/receipt storage |
| **AI Assistant & OCR** | Google Gemini API | Free Tier (`gemini-3.5-flash` / `gemini-3.5-flash-lite`) | Server-side only; core finance app keeps working if quota is reached |

> **Important Honesty & Policy Notices Before Starting:**
> 1. **Vercel Hobby** is strictly for personal / non-commercial deployments. Commercial use requires Vercel Pro.
> 2. **TiDB Cloud Starter** includes 5 GiB row storage and 50M RUs/month at $0 with no credit card required by default (enforces a hard free spending limit of $0 unless you explicitly add billing). Idle clusters may auto-pause and take a few seconds to wake on first connection—FinTrack's `withDatabaseRetry` and `prismaDeploy.ts` retry transient wake-up interruptions automatically.
> 3. **Supabase Storage Free Plan** requires **no payment card**, includes **1 GB file storage** and **5 GB egress** at $0 with no automatic overage billing, and is used **exclusively for private object storage** (all relational data stays in TiDB Cloud Starter). Note that free Supabase projects pause after **7 consecutive days of inactivity** and can be resumed in one click from the Supabase dashboard.
> 4. **Render Free** grants **750 shared free instance hours/month per workspace** across *both* `fintrack-api` and `fintrack-ai-analytics`, with **512 MB RAM**, **0.1 CPU**, and **15-minute inactivity spin-down** (30–60s cold-start wake). Running two busy services continuously can exceed 750 combined hours; do not use synthetic keep-alive pingers.
> 5. **Strict TLS Enforcement:** FinTrack always enforces `sslaccept=strict` with trusted CA verification (`DATABASE_SSL_REJECT_UNAUTHORIZED=true`) and explicitly refuses `sslaccept=accept_invalid_certs`, `ssl-mode=DISABLED`, or `DATABASE_SSL_REJECT_UNAUTHORIZED=false`.
> 6. **Gemini API Free Tier Privacy:** Under Google's Free Tier terms (outside EEA/UK/CH), prompts and receipts sent to the Free Tier may be used by Google to improve products and reviewed by humans. Do not send highly confidential production financial records to the Free Tier without linking a paid Gemini API billing project.

---

## Step 1: Synchronize the Repository to GitHub & Verify CI

1. Verify your local workspace is clean and tests pass:
   ```bash
   npm ci
   npm run db:generate
   npm run db:validate
   npm run lint
   npm run build
   npm audit --omit=dev --audit-level=high
   npm test
   ```
2. Confirm no `.env` file or `private_storage/` directory is tracked:
   ```bash
   git status
   ```
3. Push to your GitHub repository (`main` branch) and verify the **FinTrack CI** workflow in GitHub **Actions** turns green across all four jobs:
   - `Web & Express API (Install, Lint, Build, Prisma, Unit & Integration Tests)`
   - `Isolated MySQL 8.4 LTS Migration Verification`
   - `Isolated TiDB Migration Verification`
   - `Python FastAPI Analytics (Syntax, Unit Tests & Docker Build)`

---

## Step 2: Provision TiDB Cloud Starter

1. Go to [https://tidbcloud.com/](https://tidbcloud.com/) and sign in or create a free **TiDB Cloud** account.
2. Click **Create Cluster** and select **Starter** (free tier):
   - **Cloud Provider & Region:** Choose the region closest to your chosen Render region (e.g., **AWS us-west-2 / Oregon** near Render Oregon, **AWS eu-central-1 / Frankfurt** near Render Frankfurt, or **AWS ap-southeast-1 / Singapore** near Render Singapore).
   - **Cluster Name:** `fintrack-prod`
   - **Spending Limit:** Leave at **$0 / month** (free Starter cap).
3. Click **Create** and wait ~30 seconds until cluster status becomes **Available**.

---

## Step 3: Create the `fintrack_db` Database & Application User

1. In TiDB Cloud Console, open your `fintrack-prod` cluster and click **Connect**:
   - Select **Connect with: Prisma** (or **General / MySQL CLI**).
   - Click **Generate Password** for the cluster root user and save it securely in your password manager.
   - Note your **Host** (e.g. `gateway01.us-west-2.prod.aws.tidbcloud.com`), **Port** (`4000`), and **User Prefix** (e.g. `2abcXYZ12345`).
2. Open TiDB Cloud's built-in **SQL Editor** (or connect via MySQL CLI with `--ssl-mode=VERIFY_IDENTITY`) and create the `fintrack_db` database and a least-privilege application user:
   ```sql
   CREATE DATABASE IF NOT EXISTS fintrack_db
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;

   -- Replace <USER_PREFIX> with your TiDB Cloud cluster prefix (same prefix as `<PREFIX>.root`)
   CREATE USER '<USER_PREFIX>.fintrack_app'@'%'
     IDENTIFIED BY 'REPLACE_WITH_STRONG_32_CHAR_PASSWORD';

   GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
     ON fintrack_db.*
     TO '<USER_PREFIX>.fintrack_app'@'%';

   FLUSH PRIVILEGES;
   ```
   *(If you prefer using the generated `<USER_PREFIX>.root` user initially, you only need the `CREATE DATABASE IF NOT EXISTS fintrack_db ...` statement, though a least-privilege application user is recommended for production.)*
3. **Optional Network Tightening (Recommended):**
   - In TiDB Cloud → `fintrack-prod` → **Settings → Networking → IP Access List**, once `fintrack-api` is created on Render, you may replace `0.0.0.0/0` with your Render region's outbound IPv4 CIDRs (from Render Dashboard → `fintrack-api` → **Connect → Outbound**).

---

## Step 4: Construct the Strict-TLS `DATABASE_URL`

Construct your production `DATABASE_URL` (always URL-encode special characters in the password: `@` → `%40`, `#` → `%23`, `!` → `%21`, `%` → `%25`):

```env
DATABASE_URL="mysql://<USER_PREFIX>.fintrack_app:<URL_ENCODED_PASSWORD>@gateway01.<region>.prod.aws.tidbcloud.com:4000/fintrack_db?sslaccept=strict"
```

### How Strict TLS Certificate Verification Works on TiDB Cloud Starter
- TiDB Cloud Starter endpoints (`*.tidbcloud.com:4000`) use TLS certificates signed by **Let's Encrypt ISRG Root X1**, which is trusted by default in Render's Debian/Ubuntu Linux CA store (`/etc/ssl/certs/ca-certificates.crt`).
- FinTrack's `parseMysqlDatabaseUrl` (`apps/api/src/config/env.ts`) automatically:
  1. Detects `*.tidbcloud.com` as `providerHint: 'tidb-cloud'`.
  2. Enforces `sslaccept=strict`.
  3. Attaches `sslcert=/etc/ssl/certs/ca-certificates.crt` (when no custom `DATABASE_SSL_CA_PATH` or `DATABASE_SSL_CA_CERT` is set) so Prisma's MySQL engine performs full CA chain + hostname verification without requiring you to upload a separate CA certificate file.
  4. Applies conservative Render Free pool defaults (`connection_limit=5`, `pool_timeout=20`, `connect_timeout=15`).
  5. Blocks any attempt to disable TLS (`sslaccept=accept_invalid_certs`, `ssl-mode=DISABLED`, `ssl={"rejectUnauthorized":false}`, or `DATABASE_SSL_REJECT_UNAUTHORIZED=false`).
- *(If you later upgrade to TiDB Cloud Dedicated with a private CA bundle, simply set `DATABASE_SSL_CA_PATH=/etc/secrets/tidb-ca.pem` or paste the PEM/base64 into `DATABASE_SSL_CA_CERT` — no code changes required.)*

---

## Step 5: Create a Private Supabase Storage Bucket & S3 Access Keys

> Supabase is used **exclusively for private object/document storage** via its S3-compatible protocol. FinTrack's relational database remains TiDB Cloud Starter.

1. Sign in to [https://supabase.com/dashboard](https://supabase.com/dashboard) (no payment card required on the Free Plan).
2. Click **New project**:
   - **Project name:** `fintrack-storage`
   - **Region:** **Southeast Asia (Singapore) — `ap-southeast-1`** (or the region closest to your Render deployment)
   - **Plan:** **Free** ($0/month)
3. Once provisioned, open **Storage → New bucket**:
   - **Bucket name:** `fintrack-documents`
   - **Public bucket:** Leave **OFF (Private)** — FinTrack streams all receipts, invoices, and attachments strictly through authenticated workspace checks and short-lived (`300s`) HMAC-SHA256 signed API links.
   - **Restrict file size (optional):** `10 MB` (matches `DOCUMENT_MAX_FILE_SIZE_MB=10`).
   - **Allowed MIME types (optional):** `image/jpeg, image/png, image/webp, application/pdf`.
4. Open **Project Settings → Storage** (scroll to **S3 Connection / S3 Access Keys**):
   - Copy the **S3 Endpoint**: `https://<SUPABASE_PROJECT_REF>.storage.supabase.co/storage/v1/s3` → set as `DOCUMENT_S3_ENDPOINT`.
   - Copy the **Region**: `ap-southeast-1` (must match your exact Supabase project region; do **not** use `auto`) → set as `DOCUMENT_S3_REGION`.
   - Click **New access key**, name it `fintrack-api-storage`, and save:
     - **Access Key ID** → `DOCUMENT_S3_ACCESS_KEY_ID`
     - **Secret Access Key** → `DOCUMENT_S3_SECRET_ACCESS_KEY`
   - Keep `DOCUMENT_STORAGE_DRIVER=supabase`, `DOCUMENT_S3_BUCKET=fintrack-documents`, `DOCUMENT_S3_PREFIX=documents`, `DOCUMENT_S3_FORCE_PATH_STYLE=true`, `DOCUMENT_MAX_FILE_SIZE_MB=10`, and `DOCUMENT_SIGNED_URL_TTL_SECONDS=300` on Render `fintrack-api` **only** (never place S3 keys in Vercel/frontend).

*(Optional backward compatibility: FinTrack still supports Cloudflare R2 via `DOCUMENT_STORAGE_DRIVER=r2` + `DOCUMENT_S3_REGION=auto`, and local development storage via `DOCUMENT_STORAGE_DRIVER=local`.)*

---

## Step 6: Generate a Google Gemini API Key

1. Open [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) and click **Create API key**.
2. Save the key for `GEMINI_API_KEY` on Render `fintrack-api` **only** (never add it to Vercel).
3. FinTrack recommends `GEMINI_MODEL=gemini-3.5-flash` and `GEMINI_OCR_MODEL=gemini-3.5-flash-lite` server-side with separate timeouts for chat (`GEMINI_TIMEOUT_MS=25000`) and multimodal PDF/image OCR (`GEMINI_OCR_TIMEOUT_MS=90000`), bounded retries with exponential backoff, and structured Render log diagnostics (`[FinTrack:Gemini]`, `[FinTrack:OCR]`, `[FinTrack:Storage]`). If free-tier quota is exhausted, core accounting, reporting, manual receipt entry, and statistical analytics continue working uninterrupted.

---

## Step 7: Deploy Both Backend Services on Render via Blueprint (`render.yaml`)

1. Open [https://dashboard.render.com](https://dashboard.render.com) → **New + → Blueprint**.
2. Connect your GitHub repository; Render reads `/render.yaml` and proposes two **Free** services:
   - `fintrack-ai-analytics` (Docker, `rootDir: services/ai-analytics`, health check `/health`)
   - `fintrack-api` (Node.js 22, `rootDir: .`, health check `/api/v1/health`)
3. Generate one strong shared internal secret locally:
   ```bash
   openssl rand -hex 32
   ```
4. Enter the secret values prompted during Blueprint creation:
   - `DATABASE_URL` (your TiDB Cloud Starter URI from Step 4)
   - `GEMINI_API_KEY`
   - `DOCUMENT_S3_ENDPOINT`, `DOCUMENT_S3_ACCESS_KEY_ID`, `DOCUMENT_S3_SECRET_ACCESS_KEY` (and confirm `DOCUMENT_S3_BUCKET=fintrack-documents` and `DOCUMENT_S3_REGION=ap-southeast-1` match your Supabase project)
   - `AI_ANALYTICS_SERVICE_KEY` (set the **exact same value** on both `fintrack-api` and `fintrack-ai-analytics`)
   - Leave `APP_URL` and `CORS_ALLOWED_ORIGINS` temporarily as `https://placeholder.vercel.app` until Step 9.
   - Leave `AI_ANALYTICS_SERVICE_URL` blank or placeholder until `fintrack-ai-analytics` finishes its first deploy.
5. Click **Apply**:
   - Let `fintrack-ai-analytics` finish building first, copy its HTTPS URL (`https://fintrack-ai-analytics-xxxx.onrender.com`), and set `AI_ANALYTICS_SERVICE_URL` on `fintrack-api`.

---

## Step 8: Verify Prisma Migrations & Backend Health Endpoints

1. On the **initial** `fintrack-api` deploy, `RUN_MIGRATIONS_ON_START=true` executes `npm run db:deploy` (`prisma migrate deploy`) idempotently against TiDB Cloud Starter before starting Express.
   - Transient wake-up/connectivity errors retry with bounded backoff; permanent migration errors (`P3018`, `P3009`, `1826`, `8200`) fail immediately without mutating migration history.
2. Check Render **Logs** for:
   ```text
   [FinTrack db:deploy] Applying idempotent Prisma MySQL migrations (provider: tidb-cloud, database: fintrack_db, TLS: strict, CA cert: configured)...
   [FinTrack db:deploy] Prisma MySQL migrations are up to date.
   FinTrack REST API listening on http://0.0.0.0:10000/api/v1
   ```
3. **Cold-start optimization:** Once initial migrations succeed, set `RUN_MIGRATIONS_ON_START=false` in Render → `fintrack-api` → **Environment** so 15-minute Free-tier cold starts skip redundant Prisma CLI checks and boot faster. Whenever you add a new migration in the future, temporarily flip `RUN_MIGRATIONS_ON_START=true` for that deploy, then flip back to `false`.
4. Verify all backend health endpoints return HTTP `200`:
   ```bash
   curl -fsS https://<your-fintrack-ai-analytics>.onrender.com/health
   curl -fsS https://<your-fintrack-api>.onrender.com/api/v1/health
   curl -fsS https://<your-fintrack-api>.onrender.com/api/v1/ready
   ```
   Expected `/api/v1/ready` JSON excerpt:
   ```json
   {
     "success": true,
     "data": {
       "service": "fintrack-api",
       "ready": true,
       "database": { "configured": true, "connected": true, "providerHint": "tidb-cloud", "tlsEnabled": true, "caConfigured": true },
       "storage": { "driver": "supabase", "configured": true, "region": "ap-southeast-1", "forcePathStyle": true }
     }
   }
   ```

---

## Step 9: Deploy the Frontend on Vercel Hobby & Wire CORS

1. Go to [https://vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Verify detected build settings (from `/vercel.json`):
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **only one** Environment Variable in Vercel (Production + Preview):
   - `VITE_API_BASE_URL` = `https://<your-fintrack-api>.onrender.com` *(exact HTTPS origin, NO trailing slash)*
4. Click **Deploy** and copy your live Vercel HTTPS URL (e.g., `https://fintrack-xxxx.vercel.app`).
5. Return to **Render → `fintrack-api` → Environment** and update:
   - `APP_URL` = `https://fintrack-xxxx.vercel.app`
   - `CORS_ALLOWED_ORIGINS` = `https://fintrack-xxxx.vercel.app`
6. Save changes so Render restarts `fintrack-api` with the exact Vercel origin allowlisted.

### Optional Same-Origin Cookie Proxy for Strict Third-Party Cookie Browsers
FinTrack emits `HttpOnly; Secure; SameSite=None; Partitioned` cookies (CHIPS) over HTTPS. If users on strict Safari/Brave profiles experience third-party cookie blocking between `*.vercel.app` and `*.onrender.com`:
- Add a proxy rewrite **before** the SPA fallback in `vercel.json`:
  ```json
  { "source": "/api/:path*", "destination": "https://<your-fintrack-api>.onrender.com/api/:path*" }
  ```
- Clear `VITE_API_BASE_URL` on Vercel so requests go same-origin through Vercel to Render. FinTrack sends `Cache-Control: private, no-store, no-cache, max-age=0` on every `/api/*` response so Vercel's CDN never caches cookies or financial data.

---

## Step 10: End-to-End Verification Checklist

Test every module on your live Vercel URL:
1. Register a new account and verify login persists across page reload (DevTools → Application → Cookies shows `fintrack_sid` with `HttpOnly`, `Secure`, `SameSite=None`, `Partitioned`).
2. Add a Personal account, income, expense, internal transfer, budget, savings goal, and upcoming bill; confirm Dashboard charts and Net Worth reconcile.
3. Switch to Business workspace (or create a company), add a customer, vendor, product, invoice, payment, and vendor bill; verify strict isolation from Personal data.
4. Open **Financial Reports** and export PDF, CSV, and ExcelJS `.xlsx`.
5. Open **Receipts & Documents**, upload a receipt image/PDF, confirm it uploads to Supabase Storage (`fintrack-documents/documents/...`), runs Gemini OCR extraction, and downloads via a temporary `300s` signed URL.
6. Open **AI Finance Assistant**, **Cash Flow Forecast**, and **Anomaly Detection**; verify live FastAPI/Gemini responses.
7. Verify **Logout** revokes the session cookie and blocks further authenticated requests.

---

## Step 11: Backups, Recovery & Troubleshooting

### Database Backups & Restore
1. **TiDB Cloud Export / Snapshots:** Use TiDB Cloud Console → `fintrack-prod` → **Export** (or scheduled encrypted logical exports via `mysqldump` / Dumpling).
2. **Encrypted Logical Export (`mysqldump` + `openssl`):**
   ```bash
   mysqldump --host=gateway01.<region>.prod.aws.tidbcloud.com --port=4000 \
     --user=<USER_PREFIX>.fintrack_app --password \
     --ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/ssl/certs/ca-certificates.crt \
     --single-transaction --set-gtid-purged=OFF fintrack_db \
     | gzip -9 \
     | openssl enc -aes-256-cbc -pbkdf2 -salt -out fintrack-backup-$(date +%F).sql.gz.enc
   ```
   Store encrypted `.enc` archives in offline encrypted storage or a separate private backup bucket (never in Git).
3. **Restore from Encrypted Backup (into a clean target DB):**
   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -in fintrack-backup-YYYY-MM-DD.sql.gz.enc \
     | gunzip \
     | mysql --host=<TARGET_HOST> --port=4000 --user=<TARGET_USER> --password \
       --ssl-mode=VERIFY_IDENTITY --ssl-ca=/etc/ssl/certs/ca-certificates.crt fintrack_db
   ```
4. **Prisma Migration Safety:** Prisma `migrate deploy` is forward-only; never run `prisma migrate reset` in production. To roll back a schema change, restore from backup or author a new forward corrective migration.

### Common Troubleshooting
| Symptom | Likely Cause | Fix |
|---|---|---|
| `P1001: Can't reach database server` | TiDB Cloud IP Access List blocks Render outbound IPs or cluster waking | Add Render regional outbound CIDRs (or `0.0.0.0/0` with strong credentials + strict TLS) in TiDB Cloud → Networking → IP Access List |
| TLS certificate verification error | Missing CA store on custom OS image | Verify `DATABASE_URL` uses port `4000` + `sslaccept=strict`; on non-standard Linux images set `DATABASE_SSL_CA_PATH=/etc/ssl/certs/ca-certificates.crt` |
| `403 CSRF_VALIDATION_FAILED` or CORS error | `APP_URL` / `CORS_ALLOWED_ORIGINS` has trailing slash or wrong Vercel URL | Set exact `https://<app>.vercel.app` (no trailing slash) on Render `fintrack-api` |
| First request takes 30–60s | Render Free 15-min inactivity spin-down (or TiDB Starter wake) | Expected on Free tier; set `RUN_MIGRATIONS_ON_START=false` after initial migration to speed up wakeups |
| `429 GEMINI_QUOTA_EXCEEDED` | Gemini API free-tier RPM/RPD limit hit | Wait and retry; core FinTrack accounting, manual receipt entry, and reporting continue normally |
| `504 GEMINI_TIMEOUT` / `502 GEMINI_MODEL_UNAVAILABLE` | Large/slow PDF OCR or unavailable model override | Inspect `[FinTrack:Gemini]` / `[FinTrack:OCR]` Render logs; verify `GEMINI_OCR_TIMEOUT_MS=90000`, `GEMINI_API_KEY`, and supported models (`GEMINI_MODEL=gemini-3.5-flash`, `GEMINI_OCR_MODEL=gemini-3.5-flash-lite`) |
| Blank or blocked PDF preview | `APP_URL` / `CORS_ALLOWED_ORIGINS` mismatch or expired 300s signed link | Ensure `APP_URL` and `CORS_ALLOWED_ORIGINS` match the exact Vercel HTTPS origin (no trailing slash) so signed PDFs pass CORS and CSP `frame-ancestors`; click **Retry Preview** or **Download PDF** |
| `503 STORAGE_NOT_CONFIGURED` / `503 STORAGE_AUTH_ERROR` | Missing or invalid Supabase S3 env vars | Verify `DOCUMENT_STORAGE_DRIVER=supabase`, `DOCUMENT_S3_BUCKET=fintrack-documents`, `DOCUMENT_S3_REGION=ap-southeast-1` (exact project region, not `auto`), `DOCUMENT_S3_ENDPOINT=https://<ref>.storage.supabase.co/storage/v1/s3`, `DOCUMENT_S3_FORCE_PATH_STYLE=true`, and valid S3 access keys |
| `503 EPHEMERAL_STORAGE_FORBIDDEN` | `DOCUMENT_STORAGE_DRIVER=local` set in production | Switch to `DOCUMENT_STORAGE_DRIVER=supabase` (Render's local disk is ephemeral and loses files on redeploy/restart) |
