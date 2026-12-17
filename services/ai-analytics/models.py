from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class TransactionRecord(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    date: str = Field(..., min_length=10, max_length=32, description="ISO YYYY-MM-DD")
    amount: float = Field(..., ge=0, allow_inf_nan=False)
    type: Literal["income", "expense", "transfer"]
    category: str = Field(default="Uncategorized", max_length=120)
    merchant: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=255)
    is_internal_transfer: bool = False


class UpcomingObligation(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., ge=0, allow_inf_nan=False)
    due_date: str = Field(..., min_length=7, max_length=32)
    status: str = Field(default="upcoming", max_length=40)


class BudgetRecord(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    category: str = Field(..., min_length=1, max_length=120)
    limit_amount: float = Field(..., ge=0, allow_inf_nan=False)
    spent_amount: float = Field(..., ge=0, allow_inf_nan=False)
    previous_spent: float = Field(default=0.0, ge=0, allow_inf_nan=False)


class AnalyticsPayload(BaseModel):
    workspace_id: str = Field(..., min_length=1, max_length=120)
    workspace_name: str = Field(..., min_length=1, max_length=160)
    scope: Literal["personal", "business"]
    currency: str = Field(default="INR", min_length=3, max_length=8)
    current_cash_balance: float = Field(default=0.0, allow_inf_nan=False)
    horizon_months: int = Field(default=6, ge=1, le=12)
    transactions: List[TransactionRecord] = Field(default_factory=list, max_length=5000)
    upcoming_obligations: List[UpcomingObligation] = Field(default_factory=list, max_length=500)
    budgets: List[BudgetRecord] = Field(default_factory=list, max_length=200)
    overdue_receivables: float = Field(default=0.0, ge=0, allow_inf_nan=False)


class ForecastMonthPoint(BaseModel):
    month_key: str
    label: str
    expected_income: float
    expected_expenses: float
    net_cash_flow: float
    estimated_cash_balance: float
    lower_bound_balance: float
    upper_bound_balance: float
    upcoming_payment_pressure: float
    shortage_risk: bool


class ForecastResponse(BaseModel):
    engine: Literal["python-fastapi"] = "python-fastapi"
    model_name: str
    is_estimate: bool = True
    disclaimer: str
    workspace_id: str
    scope: Literal["personal", "business"]
    currency: str
    starting_cash_balance: float
    horizon_months: int
    total_expected_income: float
    total_expected_expenses: float
    ending_estimated_cash_balance: float
    shortage_months: List[str]
    upcoming_payment_pressure_total: float
    confidence_level_pct: float
    uncertainty_margin_pct: float
    assumptions: List[str]
    series: List[ForecastMonthPoint]


class AnomalyItem(BaseModel):
    id: str
    transaction_id: Optional[str] = None
    alert_type: Literal[
        "UNUSUAL_AMOUNT",
        "UNEXPECTED_PATTERN",
        "POSSIBLE_DUPLICATE",
        "SUDDEN_EXPENSE_INCREASE",
    ]
    severity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    algorithm: str
    anomaly_score: float
    title: str
    explanation: str
    detected_amount: float
    expected_amount: float
    category: str
    date: str
    status: Literal["OPEN", "CONFIRMED_LEGITIMATE", "FLAGGED_SUSPICIOUS", "DISMISSED"] = "OPEN"


class AnomalyResponse(BaseModel):
    engine: Literal["python-fastapi"] = "python-fastapi"
    model_summary: str
    workspace_id: str
    scope: Literal["personal", "business"]
    currency: str
    analyzed_transactions: int
    anomalies: List[AnomalyItem]


class SmartInsightItem(BaseModel):
    id: str
    category: str
    kind: Literal[
        "SPENDING_TREND",
        "UNUSUAL_EXPENSE",
        "POSSIBLE_DUPLICATE",
        "EXPENSE_INCREASE",
        "BUDGET_OVERRUN",
        "SUGGESTION",
    ]
    severity: Literal["INFO", "WARNING", "CRITICAL"]
    title: str
    summary: str
    impact_amount: float
    recommendation: str


class SmartInsightsResponse(BaseModel):
    engine: Literal["python-fastapi"] = "python-fastapi"
    workspace_id: str
    scope: Literal["personal", "business"]
    currency: str
    insights: List[SmartInsightItem]
