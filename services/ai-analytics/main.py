from __future__ import annotations

import hmac
import os
from fastapi import Depends, FastAPI, Header, HTTPException, status

from analytics_engine import (
    compute_anomaly_detection,
    compute_cash_flow_forecast,
    compute_smart_insights,
)
from models import (
    AnalyticsPayload,
    AnomalyResponse,
    ForecastResponse,
    SmartInsightsResponse,
)

app = FastAPI(
    title="FinTrack AI Analytics Service",
    version="1.0.0",
    description=(
        "Standalone FastAPI microservice powered by Pandas, NumPy, and Scikit-learn "
        "for workspace-isolated cash flow forecasting, Isolation Forest anomaly detection, "
        "and smart financial insights."
    ),
)


def verify_internal_service_auth(
    x_fintrack_service_key: str = Header(..., alias="X-FinTrack-Service-Key"),
    x_workspace_id: str = Header(..., alias="X-Workspace-Id"),
    x_workspace_scope: str = Header(..., alias="X-Workspace-Scope"),
) -> dict:
    expected_key = os.getenv("AI_ANALYTICS_SERVICE_KEY", "").strip()
    if not expected_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI_ANALYTICS_SERVICE_KEY is not configured on the analytics service.",
        )
    if not hmac.compare_digest(x_fintrack_service_key.strip(), expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service credentials.",
        )
    if x_workspace_scope not in ("personal", "business"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid X-Workspace-Scope header.",
        )
    return {
        "workspace_id": x_workspace_id.strip(),
        "scope": x_workspace_scope.strip(),
    }


def _assert_workspace_binding(payload: AnalyticsPayload, ctx: dict) -> None:
    if payload.workspace_id != ctx["workspace_id"] or payload.scope != ctx["scope"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Workspace scope mismatch between authenticated headers and payload.",
        )


@app.get("/health")
def health() -> dict:
    return {
        "service": "fintrack-ai-analytics",
        "status": "ok",
        "stack": ["fastapi", "pandas", "numpy", "scikit-learn"],
    }


@app.post("/api/v1/analytics/forecast", response_model=ForecastResponse)
def forecast_cash_flow(
    payload: AnalyticsPayload,
    ctx: dict = Depends(verify_internal_service_auth),
) -> ForecastResponse:
    _assert_workspace_binding(payload, ctx)
    return compute_cash_flow_forecast(payload)


@app.post("/api/v1/analytics/anomalies", response_model=AnomalyResponse)
def detect_anomalies(
    payload: AnalyticsPayload,
    ctx: dict = Depends(verify_internal_service_auth),
) -> AnomalyResponse:
    _assert_workspace_binding(payload, ctx)
    return compute_anomaly_detection(payload)


@app.post("/api/v1/analytics/insights", response_model=SmartInsightsResponse)
def generate_insights(
    payload: AnalyticsPayload,
    ctx: dict = Depends(verify_internal_service_auth),
) -> SmartInsightsResponse:
    _assert_workspace_binding(payload, ctx)
    return compute_smart_insights(payload)
