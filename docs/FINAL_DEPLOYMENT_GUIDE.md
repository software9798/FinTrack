# FinTrack v2.4.0 — Final Zero-Cost Cloud Deployment Guide

This guide walks step-by-step through deploying **FinTrack v2.4.0** end-to-end on **$0/month free-tier cloud infrastructure** using free platform-provided HTTPS domains (no custom domain required).

---

## Architecture Overview

| Layer | Platform | Free-Tier Plan | Notes |
|---|---|---|---|
| **Source & CI/CD** | GitHub + GitHub Actions | Free (public/private within free minutes) | Automated lint, build, unit/integration tests, MySQL 8.4 migration check, Python pytest, Docker build |
| **Frontend SPA** | Vercel | Hobby (Personal / non-commercial use only) | React + Vite + TypeScript served from `dist/` via `vercel.json` |
| **REST API Backend** | Render | Free Web Service (Node.js 22) | Express + Prisma MySQL + Argon2id + Gemini SDK + R2 S3 SDK (`/api/v1/health`, `/api/v1/ready`) |
| **AI Analytics Service** | Render | Free Docker Web Service (Python 3.11) | FastAPI + Pandas + NumPy + Scikit-learn (`/health`, shared `X-FinTrack-Service-Key`) |
| **Primary Database** | Oracle Cloud Infrastructure (OCI) | Always Free MySQL HeatWave | 1 standalone MySQL 8.4/8.0 DB System (50 GB storage + 50 GB backups) in home region |
| **DB Connectivity** | OCI Network Load Balancer (L4 TCP) | Always Free (1 NLB included) | Public subnet L4 TCP passthrough to private MySQL HeatWave subnet, restricted to Render regional outbound IPs |
| **Private File Storage** | Cloudflare R2 | Free Tier (10 GB/mo, 1M Class A, 10M Class B, $0 egress) | Private bucket only; requires payment method on file for KYC/overages |
| **AI Assistant & OCR** | Google Gemini API | Free Tier (`gemini-4-hydrogen`) | Server-side only; core finance app keeps working if quota is reached |

> **Important Honesty & Policy Notices Before Starting:**
> 1. **Vercel Hobby** is strictly for personal / non-commercial deployments. Commercial use requires Vercel Pro.
> 2. **Cloudflare R2** is $0/month within 10 GB storage, 1M Class A ops, and 10M Class B ops, **but requires adding a credit card** to activate R2 and has no hard auto-cutoff if you exceed the free quota. Configure Cloudflare billing alerts immediately.
> 3. **Oracle Cloud Always Free** requires identity verification (credit/debit card) at signup and restricts Always Free MySQL HeatWave to your tenancy's **home region**.
> 4. **Render Free** grants **750 shared free instance hours/month per workspace** across *both* `fintrack-api` and `fintrack-ai-analytics`, with **512 MB RAM**, **0.1 CPU**, and **15-minute inactivity spin-down** (30–60s cold-start wake). Running two busy services continuously can exceed 750 combined hours; do not use synthetic keep-alive pingers.
> 5. **Strict TLS Hostname Verification over OCI NLB (Important Blocker Notice):** Because OCI Network Load Balancer operates at Layer 4 (TCP passthrough), Prisma (`sslaccept=strict`) validates the MySQL HeatWave server's TLS certificate directly (CA + hostname CN/SAN). Oracle's auto-generated server certificate uses the DB System's internal OCI hostname as its CN, **not** the NLB's public IP address. To satisfy strict TLS (`sslaccept=strict` without ever disabling certificate validation), you must either:
>    - **Recommended (Zero-Cost via OCI Certificates + BYOC / DNS):** Configure Bring Your Own Certificate (BYOC) on Oracle MySQL HeatWave whose SAN includes the hostname/IP you connect to (or a free DNS record pointing to your OCI NLB public IP) and supply the issuing CA PEM via `DATABASE_SSL_CA_CERT` or `DATABASE_SSL_CA_PATH`; **OR**
>    - **Alternative (OCI Always Free Compute SSH/WireGuard or Aiven MySQL Free):** If your OCI account cannot issue a matching BYOC certificate for the NLB IP/hostname, FinTrack retains full strict-TLS support for any managed MySQL 8 endpoint with a matching hostname certificate (such as Aiven MySQL). **Never set `sslaccept=accept_invalid_certs` or `DATABASE_SSL_REJECT_UNAUTHORIZED=false` — FinTrack intentionally blocks disabling TLS validation.**
> 6. **Gemini API Free Tier Privacy:** Under Google's Free Tier terms (outside EEA/UK/CH), prompts and receipts sent to the Free Tier may be used by Google to improve products and reviewed by humans. Do not send highly confidential production financial records to the Free Tier without linking a paid Gemini API billing project.

---

## Step 1: Synchronize the Final Repository to GitHub

1. Verify your local workspace is clean and tests pass:
   ```bash
   npm ci
   npm run lint
   npm run build
   npm test
   ```
2. Confirm no `.env` file or `private_storage/` directory is staged:
   ```bash
   git status
   ```
3. Push to your GitHub repository (`main` branch) and verify the **FinTrack CI** workflow in GitHub **Actions** turns green across all three jobs:
   - `Web & Express API`
   - `Isolated MySQL 8.4 LTS Migration Verification`
   - `Python FastAPI Analytics (Syntax, Unit Tests & Docker Build)`

---

## Step 2: Create an Oracle Cloud Free Tier Account

1. Go to [https://www.oracle.com/cloud/free/](https://www.oracle.com/cloud/free/) and sign up for an **Oracle Cloud Free Tier** account.
2. Choose your **Home Region** carefully (closest to your intended Render region — e.g., **US West (Phoenix/San Jose)** near Render Oregon, **Germany Central (Frankfurt)** near Render Frankfurt, or **Singapore** near Render Singapore).
   - **Critical:** Always Free MySQL HeatWave can **only** be created in your tenancy's **Home Region**.
3. Complete card verification (Oracle does not charge Always Free resources unless you explicitly upgrade to Pay-As-You-Go).

---

## Step 3: Create Oracle Cloud Always Free MySQL HeatWave

1. In the **OCI Console**, open the navigation menu → **Networking → Virtual Cloud Networks**.
2. Click **Start VCN Wizard → Create VCN with Internet Connectivity → Start VCN Wizard**:
   - Name: `fintrack-vcn`
   - VCN CIDR: `10.0.0.0/16`
   - Public Subnet CIDR: `10.0.0.0/24` (for OCI Network Load Balancer)
   - Private Subnet CIDR: `10.0.1.0/24` (for MySQL HeatWave)
   - Click **Create**.
3. Open **Databases → HeatWave MySQL → DB Systems → Create DB System**:
   - Select **Always Free** (verify the green **Always Free** badge appears!).
   - Name: `fintrack-mysql`
   - Standalone DB System (MySQL **8.4 LTS** or **8.0**).
   - Administrator Username: `admin` (record a strong password in your password manager).
   - Networking: select `fintrack-vcn` and **Private Subnet (`10.0.1.0/24`)**.
   - Backup: enable **Automatic Backups** (included in Always Free 50 GB backup quota; set retention to 7 days).
   - Click **Create** and wait until status becomes **Active**.
4. Open `fintrack-mysql` → **Connections** tab and note its **Private IP Address** (e.g., `10.0.1.15`) and **Port** (`3306`).

---

## Step 4: Configure Secure Oracle Networking (OCI Network Load Balancer + NSGs)

Because Oracle MySQL HeatWave lives in a **private subnet**, Render cannot reach its private IP directly. Use OCI's **Always Free Network Load Balancer (L4 TCP passthrough)** restricted strictly to Render's regional outbound IP ranges.

### 4A. Get Render's Regional Outbound IP CIDRs
1. Choose one Render region for both `fintrack-api` and `fintrack-ai-analytics` (e.g., `Oregon`, `Ohio`, `Virginia`, `Frankfurt`, or `Singapore`).
2. After creating `fintrack-api` in Step 10 (or from Render's official regional outbound IP list in Dashboard → Service → **Connect → Outbound**), copy **every** outbound IPv4 CIDR block for your chosen Render region.
3. **Never** open port `3306` to `0.0.0.0/0`.

### 4B. Create Network Security Groups (NSGs)
In **Networking → Virtual Cloud Networks → `fintrack-vcn` → Network Security Groups**:

1. **`fintrack-nlb-nsg`** (attached to the Network Load Balancer):
   - **Ingress rules:** Add one Stateful TCP rule **per Render regional outbound CIDR** (plus your own temporary admin IP `/32` when running initial setup):
     - Source CIDR: `<RENDER_OUTBOUND_CIDR>`
     - Protocol: `TCP`
     - Destination Port Range: `3306`
   - **Egress rules:**
     - Destination CIDR: `10.0.1.0/24` (private DB subnet)
     - Protocol: `TCP`
     - Destination Port Range: `3306`
2. **`fintrack-mysql-nsg`** (attached to MySQL HeatWave DB System / private subnet security list):
   - **Ingress rules:**
     - Source CIDR: `10.0.0.0/24` (public subnet where NLB lives) — or source NSG `fintrack-nlb-nsg`
     - Protocol: `TCP`
     - Destination Port Range: `3306`

### 4C. Verify Public Subnet Route Table
- Open `fintrack-vcn` → **Route Tables** → Public Subnet Route Table:
  - Confirm default route `0.0.0.0/0` targets the VCN **Internet Gateway**.

### 4D. Create the Always Free OCI Network Load Balancer
In **Networking → Load Balancers → Network Load Balancer → Create Network Load Balancer**:
1. **Name:** `fintrack-mysql-nlb`
2. **Visibility type:** `Public`
3. **IPv4 address:** `Ephemeral IP address` (free) or `Reserved Public IP` (1 reserved IP is free when attached)
4. **Subnet:** `fintrack-vcn` → **Public Subnet (`10.0.0.0/24`)**
5. **Network Security Group:** Attach `fintrack-nlb-nsg`
6. **Listener:**
   - Name: `mysql-tls-listener`
   - Protocol: `TCP`
   - Port: `3306`
7. **Backend Set:**
   - Name: `mysql-heatwave-backend-set`
   - Policy: `5-Tuple Hash`
   - **Preserve Source IP:** `Unchecked` (unchecked lets return traffic route cleanly back through NLB to the private DB subnet without asymmetric routing issues)
   - **Backend:** Add **1 single backend** using **IP Address**:
     - IP Address: `<MYSQL_PRIVATE_IP>` (e.g., `10.0.1.15`)
     - Port: `3306`
     - *(Never add more than one writeable MySQL DB System to a single NLB backend set.)*
   - **Health Check Policy:**
     - Protocol: `TCP`
     - Port: `3306`
     - Interval: `30000` ms (30s — avoids excessive MySQL `max_connect_errors` handshake noise)
     - Timeout: `5000` ms
     - Retries: `3`
8. Click **Create Network Load Balancer** and wait until the backend health check shows **OK (Green)**. Copy the NLB **Public IP Address**.

---

## Step 5: Create the `fintrack_db` Database and Restricted Application User

Connect temporarily via **OCI Bastion** (Always Free) or from your allowlisted admin IP using MySQL Shell (`mysqlsh`) or `mysql`:

```sql
CREATE DATABASE IF NOT EXISTS fintrack_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER 'fintrack_app'@'%'
  IDENTIFIED BY 'REPLACE_WITH_STRONG_32_CHAR_PASSWORD'
  REQUIRE SSL;

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
  ON fintrack_db.*
  TO 'fintrack_app'@'%';

FLUSH PRIVILEGES;
```

- Always URL-encode special characters in the password before placing it in `DATABASE_URL` (e.g., `@` → `%40`, `#` → `%23`, `!` → `%21`, `%` → `%25`).
- `REQUIRE SSL` guarantees MySQL rejects any unencrypted TCP connection even at the database level.

---

## Step 6: Configure Strict TLS Certificates

FinTrack enforces `sslaccept=strict` in Prisma and refuses `accept_invalid_certs` or `DATABASE_SSL_REJECT_UNAUTHORIZED=false`.

1. **For OCI MySQL HeatWave over OCI NLB:**
   - Because Prisma verifies both the CA chain AND the hostname CN/SAN, configure **Bring Your Own Certificate (BYOC)** in OCI **Identity & Security → Certificates** and attach it to your MySQL HeatWave DB System (OCI Docs: *MySQL HeatWave → Bring Your Own Certificates*) with a SAN matching your connection hostname (e.g., a DNS A-record pointing to the NLB public IP or the NLB IP SAN).
   - Export the CA certificate bundle PEM (`oracle-mysql-ca.pem`).
2. **Provide the CA PEM to Render `fintrack-api` (choose either Option A or Option B):**
   - **Option A (Render Secret File — Recommended):** Upload `oracle-mysql-ca.pem` in Render → `fintrack-api` → **Environment → Secret Files** at `/etc/secrets/oracle-mysql-ca.pem`, and set:
     ```env
     DATABASE_SSL_CA_PATH=/etc/secrets/oracle-mysql-ca.pem
     ```
   - **Option B (Render Env Var):** Base64-encode the PEM (`base64 -w 0 oracle-mysql-ca.pem`) and paste it into `DATABASE_SSL_CA_CERT`. FinTrack automatically materializes it to a `0600` temp file at startup.
3. **Optional Alternative (Aiven MySQL 8):** Download Aiven's `ca.pem` and supply it via `DATABASE_SSL_CA_PATH` or `DATABASE_SSL_CA_CERT` with `?ssl-mode=REQUIRED` in `DATABASE_URL`.

---

## Step 7: Create a Private Cloudflare R2 Bucket

1. Sign in to [https://dash.cloudflare.com](https://dash.cloudflare.com) → **R2 Object Storage**.
2. Activate R2 (Cloudflare requires a payment method on file for KYC/overages; usage within 10 GB/mo, 1M Class A ops, and 10M Class B ops costs **$0**).
3. Go to **Manage Account → Notifications → Add → Billing** and set a usage alert before exceeding the free tier.
4. Click **Create bucket**:
   - Name: `fintrack-private-docs`
   - Location: Automatic (closest to Render region)
   - Storage class: **Standard** (only Standard is included in the free tier; do NOT choose Infrequent Access).
5. In Bucket **Settings**:
   - Confirm **R2.dev subdomain** is **Disabled**.
   - Confirm **Custom Domains** are **None** (bucket stays 100% private; FinTrack streams downloads via short-lived HMAC-SHA256 signed API links).
6. Note your **Cloudflare Account ID** and S3 API endpoint:
   `https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com`

---

## Step 8: Generate Scoped Cloudflare R2 API Credentials

1. In Cloudflare **R2 → Manage R2 API Tokens → Create API token**:
   - Token name: `fintrack-api-r2`
   - Permissions: **Object Read & Write**
   - Specify bucket(s): **Apply to specific buckets only → `fintrack-private-docs`**
   - TTL: Set rotation schedule (e.g., 1 year).
2. Copy and save securely:
   - `Access Key ID` → `DOCUMENT_S3_ACCESS_KEY_ID`
   - `Secret Access Key` → `DOCUMENT_S3_SECRET_ACCESS_KEY`

---

## Step 9: Generate a Google Gemini API Key

1. Open [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) and click **Create API key**.
2. Copy the key for `GEMINI_API_KEY` on Render `fintrack-api` **only** (never add it to Vercel).
3. FinTrack uses the free-tier-eligible `gemini-4-hydrogen` model server-side with bounded timeouts (`20s`) and retries (`2`). If free-tier quota is exhausted, core accounting, reporting, and statistical analytics continue working uninterrupted.

---

## Step 10–12: Create the Render Blueprint & Deploy Both Backend Services

1. Open [https://dashboard.render.com](https://dashboard.render.com) → **New + → Blueprint**.
2. Connect your GitHub repository; Render reads `/render.yaml` and proposes two **Free** services:
   - `fintrack-ai-analytics` (Docker, `rootDir: services/ai-analytics`, health check `/health`)
   - `fintrack-api` (Node.js 22, `rootDir: .`, health check `/api/v1/health`)
3. Generate one strong shared internal secret locally:
   ```bash
   openssl rand -hex 32
   ```
4. Enter the secret values prompted during Blueprint creation (`DATABASE_URL`, `DATABASE_SSL_CA_CERT` or `DATABASE_SSL_CA_PATH`, `GEMINI_API_KEY`, `DOCUMENT_S3_*`, and the **same** `AI_ANALYTICS_SERVICE_KEY` on both services).
   - Leave `APP_URL` and `CORS_ALLOWED_ORIGINS` temporarily as `https://placeholder.vercel.app` until Step 18.
   - Leave `AI_ANALYTICS_SERVICE_URL` blank or placeholder until `fintrack-ai-analytics` finishes its first deploy.
5. Click **Apply**:
   - **Deploy order:** Let `fintrack-ai-analytics` finish building first, copy its HTTPS URL (`https://fintrack-ai-analytics-xxxx.onrender.com`), and paste it into `AI_ANALYTICS_SERVICE_URL` on `fintrack-api`.
   - Copy `fintrack-api`'s regional outbound IPs (**Connect → Outbound**) into `fintrack-nlb-nsg` in OCI (Step 4B) before `fintrack-api` runs migrations!

---

## Step 13: Execute Safe Prisma Production Migrations

Render Free does not support paid `preDeployCommand`. FinTrack handles this safely:

1. On the **initial** `fintrack-api` deploy, `RUN_MIGRATIONS_ON_START=true` runs `npm run db:deploy` (`prisma migrate deploy` with 3-attempt exponential backoff) idempotently before starting Express.
2. Check Render **Logs** for:
   ```text
   [FinTrack db:deploy] Prisma MySQL migrations are up to date.
   FinTrack REST API listening on http://0.0.0.0:10000/api/v1
   ```
3. **Cold-start optimization:** Once the initial migration succeeds, set `RUN_MIGRATIONS_ON_START=false` in Render → `fintrack-api` → **Environment** so 15-minute Free-tier cold starts skip redundant Prisma CLI checks and boot faster.
4. Whenever you add a new Prisma migration in the future, temporarily flip `RUN_MIGRATIONS_ON_START=true` for that single deploy (or run `DATABASE_URL=... npm run db:deploy` from an allowlisted admin machine), then flip it back to `false`.

---

## Step 14–15: Configure All Render Env Vars & Verify Backend Health Endpoints

Verify both services respond with HTTP `200`:

```bash
# Python FastAPI health
curl -fsS https://<your-fintrack-ai-analytics>.onrender.com/health

# Express API liveness health
curl -fsS https://<your-fintrack-api>.onrender.com/api/v1/health

# Express API full readiness (returns 200 ONLY when MySQL connected + R2 configured)
curl -fsS https://<your-fintrack-api>.onrender.com/api/v1/ready
```

Expected `/api/v1/ready` JSON excerpt:
```json
{
  "success": true,
  "data": {
    "service": "fintrack-api",
    "ready": true,
    "database": { "configured": true, "connected": true, "tlsEnabled": true },
    "storage": { "driver": "r2", "configured": true }
  }
}
```

---

## Step 16–19: Deploy the Frontend on Vercel Hobby & Wire CORS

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
- Clear `VITE_API_BASE_URL` (leave empty) on Vercel so requests go same-origin through Vercel to Render.
- FinTrack already sends `Cache-Control: private, no-store, no-cache, max-age=0` on every `/api/*` response so Vercel's CDN will never cache `Set-Cookie` or financial responses. Note that Vercel Hobby edge rewrites may time out on slow >10s–60s cold starts, so direct `VITE_API_BASE_URL` remains the default.

---

## Step 20–21: End-to-End Verification Checklist

Test every FinTrack module on your live Vercel URL:
1. Register a new account and verify login persists across page reload (check DevTools → Application → Cookies for `fintrack_sid` with `HttpOnly`, `Secure`, `SameSite=None`, `Partitioned`).
2. Add a Personal account, income, expense, budget, savings goal, and upcoming bill; confirm Dashboard charts and Net Worth reconcile.
3. Switch to Business workspace (or create a company), add a customer, invoice, payment, and vendor bill; verify strict isolation from Personal data.
4. Open **Financial Reports** and export PDF, CSV, and ExcelJS `.xlsx` (verifies `VITE_API_BASE_URL` works for `/api/v1/reports/render-export`).
5. Open **Receipts & Documents**, upload a receipt image/PDF, confirm it uploads to Cloudflare R2, triggers Gemini extraction, and downloads via signed URL.
6. Open **AI Finance Assistant**, **Cash Flow Forecast**, and **Anomaly Detection**; verify live FastAPI/Gemini responses and graceful behavior during cold starts.
7. Verify **Logout** revokes the session cookie and blocks further authenticated requests.

---

## Step 22: Backups, Recovery & Troubleshooting

### Database Backups & Restore
1. **OCI Automatic Backups:** Enabled in Step 3 (50 GB free backup storage in Always Free MySQL HeatWave). Restore via OCI Console → `fintrack-mysql` → **Backups → Restore to New DB System**.
2. **Encrypted Logical Export (`mysqldump` + `openssl`):**
   ```bash
   mysqldump --host=<OCI_NLB_HOST> --port=3306 --user=fintrack_app --password \
     --ssl-mode=VERIFY_IDENTITY --ssl-ca=oracle-mysql-ca.pem \
     --single-transaction --routines --triggers fintrack_db \
     | gzip -9 \
     | openssl enc -aes-256-cbc -pbkdf2 -salt -out fintrack-backup-$(date +%F).sql.gz.enc
   ```
   Store encrypted `.enc` archives in a separate private R2 prefix or offline encrypted storage (never in Git).
3. **Restore from Encrypted Backup (into a clean target DB):**
   ```bash
   openssl enc -d -aes-256-cbc -pbkdf2 -in fintrack-backup-YYYY-MM-DD.sql.gz.enc \
     | gunzip \
     | mysql --host=<TARGET_HOST> --port=3306 --user=fintrack_app --password \
       --ssl-mode=VERIFY_IDENTITY --ssl-ca=oracle-mysql-ca.pem fintrack_db
   ```
4. **Prisma Migration Rollback Note:** Prisma `migrate deploy` is forward-only; never run `prisma migrate reset` in production. To roll back a schema change, restore from backup or author a new forward corrective migration.

### Common Troubleshooting
| Symptom | Likely Cause | Fix |
|---|---|---|
| `P1001: Can't reach database server` | Render outbound IP missing in `fintrack-nlb-nsg` | Copy all outbound CIDRs from Render → Connect → Outbound into OCI NSG ingress on port `3306` |
| TLS certificate / hostname mismatch | Connecting to raw NLB IP while MySQL cert CN is OCI private FQDN | Configure OCI BYOC certificate matching your NLB hostname/SAN and set `DATABASE_SSL_CA_PATH` or `DATABASE_SSL_CA_CERT` |
| `403 CSRF_VALIDATION_FAILED` or CORS error | `APP_URL` / `CORS_ALLOWED_ORIGINS` has trailing slash or wrong Vercel URL | Set exact `https://<app>.vercel.app` (no trailing slash) on Render `fintrack-api` |
| First request takes 30–60s | Render Free 15-min inactivity spin-down | Expected on Free tier; set `RUN_MIGRATIONS_ON_START=false` after initial migration to speed up wakeups |
| `429 GEMINI_QUOTA_EXCEEDED` | Gemini API free-tier RPM/RPD limit hit | Wait and retry; core FinTrack accounting/reporting continues normally |
| `503 STORAGE_NOT_CONFIGURED` | Missing R2 env vars | Verify `DOCUMENT_STORAGE_DRIVER=r2`, `DOCUMENT_S3_BUCKET`, `DOCUMENT_S3_ENDPOINT`, `DOCUMENT_S3_ACCESS_KEY_ID`, `DOCUMENT_S3_SECRET_ACCESS_KEY` |
