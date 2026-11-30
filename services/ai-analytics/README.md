# FinTrack AI Analytics Service (Python + FastAPI)

Standalone statistical forecasting and anomaly detection microservice for FinTrack using **FastAPI**, **Pandas**, **NumPy**, and **Scikit-learn** (`IsolationForest`).

## Security Architecture
- Never exposed directly to browsers; called strictly server-to-server from the Node.js FinTrack API.
- Authenticates every request using constant-time verification of `X-FinTrack-Service-Key` against `AI_ANALYTICS_SERVICE_KEY`.
- Enforces workspace isolation by matching `X-Workspace-Id` and `X-Workspace-Scope` (`personal` | `business`) headers against the request payload.

## Independent Deployment

```bash
cd services/ai-analytics
docker build -t fintrack-ai-analytics .
docker run -p 8000:8000 \
  -e AI_ANALYTICS_SERVICE_KEY="your-strong-shared-secret" \
  fintrack-ai-analytics
```

Configure the Node.js backend environment variables (in `.env` or Cloud Run secrets):
```env
AI_ANALYTICS_SERVICE_URL="https://your-analytics-service-url"
AI_ANALYTICS_SERVICE_KEY="your-strong-shared-secret"
```

## Endpoints
- `GET /health`
- `POST /api/v1/analytics/forecast`
- `POST /api/v1/analytics/anomalies`
- `POST /api/v1/analytics/insights`
