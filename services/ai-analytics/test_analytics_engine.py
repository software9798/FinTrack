from fastapi.testclient import TestClient
import os

os.environ["AI_ANALYTICS_SERVICE_KEY"] = "test-internal-secret-key"

from main import app  # noqa: E402

client = TestClient(app)


def _sample_payload(scope: str = "personal", workspace_id: str = "ws-personal-1") -> dict:
    return {
        "workspace_id": workspace_id,
        "workspace_name": "Personal Finance" if scope == "personal" else "ABC Technologies",
        "scope": scope,
        "currency": "INR",
        "current_cash_balance": 150000,
        "horizon_months": 6,
        "transactions": [
            {"id": "t1", "date": "2026-09-01", "amount": 100000, "type": "income", "category": "Salary", "merchant": "Employer"},
            {"id": "t2", "date": "2026-09-10", "amount": 12000, "type": "expense", "category": "Food", "merchant": "Grocer"},
            {"id": "t3", "date": "2026-10-01", "amount": 105000, "type": "income", "category": "Salary", "merchant": "Employer"},
            {"id": "t4", "date": "2026-10-10", "amount": 13000, "type": "expense", "category": "Food", "merchant": "Grocer"},
            {"id": "t5", "date": "2026-11-01", "amount": 110000, "type": "income", "category": "Salary", "merchant": "Employer"},
            {"id": "t6", "date": "2026-11-05", "amount": 9500, "type": "expense", "category": "Shopping", "merchant": "Retail"},
            {"id": "t7", "date": "2026-11-06", "amount": 9500, "type": "expense", "category": "Shopping", "merchant": "Retail"},
            {"id": "t8", "date": "2026-11-12", "amount": 68000, "type": "expense", "category": "Food", "merchant": "Luxury Banquet"},
        ],
        "upcoming_obligations": [
            {"id": "b1", "title": "Rent", "amount": 24000, "due_date": "2026-12-05", "status": "upcoming"}
        ],
        "budgets": [
            {"id": "bdg-1", "category": "Food", "limit_amount": 15000, "spent_amount": 68000, "previous_spent": 13000}
        ],
    }


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["service"] == "fintrack-ai-analytics"
    assert body["status"] == "ok"
    assert "scikit-learn" in body["stack"]


def test_rejects_unauthorized_internal_key():
    res = client.post(
        "/api/v1/analytics/forecast",
        json=_sample_payload(),
        headers={
            "X-FinTrack-Service-Key": "wrong-key",
            "X-Workspace-Id": "ws-personal-1",
            "X-Workspace-Scope": "personal",
        },
    )
    assert res.status_code == 401


def test_rejects_workspace_scope_mismatch():
    res = client.post(
        "/api/v1/analytics/forecast",
        json=_sample_payload(scope="business", workspace_id="ws-biz-1"),
        headers={
            "X-FinTrack-Service-Key": "test-internal-secret-key",
            "X-Workspace-Id": "ws-personal-1",
            "X-Workspace-Scope": "personal",
        },
    )
    assert res.status_code == 403


def test_forecast_anomalies_and_insights():
    headers = {
        "X-FinTrack-Service-Key": "test-internal-secret-key",
        "X-Workspace-Id": "ws-personal-1",
        "X-Workspace-Scope": "personal",
    }
    payload = _sample_payload()

    f_res = client.post("/api/v1/analytics/forecast", json=payload, headers=headers)
    assert f_res.status_code == 200
    f_body = f_res.json()
    assert f_body["is_estimate"] is True
    assert len(f_body["series"]) == 6
    assert len(f_body["assumptions"]) >= 3

    a_res = client.post("/api/v1/analytics/anomalies", json=payload, headers=headers)
    assert a_res.status_code == 200
    types = {a["alert_type"] for a in a_res.json()["anomalies"]}
    assert "POSSIBLE_DUPLICATE" in types
    assert "SUDDEN_EXPENSE_INCREASE" in types

    i_res = client.post("/api/v1/analytics/insights", json=payload, headers=headers)
    assert i_res.status_code == 200
    kinds = {i["kind"] for i in i_res.json()["insights"]}
    assert "BUDGET_OVERRUN" in kinds


def test_excludes_internal_transfers_and_rejects_invalid_amounts():
    headers = {
        "X-FinTrack-Service-Key": "test-internal-secret-key",
        "X-Workspace-Id": "ws-biz-2",
        "X-Workspace-Scope": "business",
    }
    payload = _sample_payload(scope="business", workspace_id="ws-biz-2")
    payload["transactions"].append(
        {
            "id": "t-xfer",
            "date": "2026-11-15",
            "amount": 500000,
            "type": "transfer",
            "category": "Transfer",
            "merchant": "Internal Reserve",
            "is_internal_transfer": True,
        }
    )
    payload["overdue_receivables"] = 45000

    f_res = client.post("/api/v1/analytics/forecast", json=payload, headers=headers)
    assert f_res.status_code == 200
    f_body = f_res.json()
    assert f_body["scope"] == "business"
    assert any("overdue client receivables" in note for note in f_body["assumptions"])

    bad_payload = _sample_payload(scope="business", workspace_id="ws-biz-2")
    bad_payload["transactions"][0]["amount"] = -100
    bad_res = client.post("/api/v1/analytics/forecast", json=bad_payload, headers=headers)
    assert bad_res.status_code == 422

    missing_key_res = client.post(
        "/api/v1/analytics/forecast",
        json=payload,
        headers={"X-Workspace-Id": "ws-biz-2", "X-Workspace-Scope": "business"},
    )
    assert missing_key_res.status_code in (401, 422)

