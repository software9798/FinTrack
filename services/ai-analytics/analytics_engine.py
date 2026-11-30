from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Tuple
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

from models import (
    AnalyticsPayload,
    AnomalyItem,
    AnomalyResponse,
    ForecastMonthPoint,
    ForecastResponse,
    SmartInsightItem,
    SmartInsightsResponse,
)

MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]


def _add_months(year: int, month: int, offset: int) -> Tuple[int, int]:
    total = (year * 12 + (month - 1)) + offset
    return total // 12, (total % 12) + 1


def _to_clean_df(payload: AnalyticsPayload) -> pd.DataFrame:
    rows = []
    for tx in payload.transactions:
        if tx.is_internal_transfer or tx.type == "transfer":
            continue
        try:
            dt = pd.to_datetime(tx.date, errors="coerce")
        except Exception:
            dt = pd.NaT
        if pd.isna(dt):
            continue
        rows.append(
            {
                "id": tx.id,
                "date": dt,
                "date_str": dt.strftime("%Y-%m-%d"),
                "month_key": dt.strftime("%Y-%m"),
                "amount": float(tx.amount),
                "type": tx.type,
                "category": tx.category or "Uncategorized",
                "merchant": (tx.merchant or "").strip(),
                "description": (tx.description or "").strip(),
            }
        )
    if not rows:
        return pd.DataFrame(
            columns=["id", "date", "date_str", "month_key", "amount", "type", "category", "merchant", "description"]
        )
    return pd.DataFrame(rows).sort_values("date")


def _damped_linear_forecast(values: np.ndarray, horizon: int) -> Tuple[np.ndarray, float]:
    n = len(values)
    if n == 0:
        return np.zeros(horizon, dtype=float), 0.0
    if n == 1:
        base = float(values[0])
        return np.full(horizon, max(0.0, base), dtype=float), max(base * 0.15, 1.0)

    x = np.arange(n, dtype=float)
    weights = np.linspace(0.6, 1.4, n)
    w_mean_x = float(np.average(x, weights=weights))
    w_mean_y = float(np.average(values, weights=weights))
    denom = float(np.sum(weights * (x - w_mean_x) ** 2))
    slope = float(np.sum(weights * (x - w_mean_x) * (values - w_mean_y)) / denom) if denom > 0 else 0.0

    # Dampen aggressive slopes so short history doesn't explode unrealistically
    max_slope = max(abs(w_mean_y) * 0.06, 1.0)
    damped_slope = float(np.clip(slope * 0.65, -max_slope, max_slope))

    fitted = w_mean_y + damped_slope * (x - w_mean_x)
    residuals = values - fitted
    std_err = float(np.std(residuals, ddof=1)) if n > 2 else max(float(np.mean(values)) * 0.12, 1.0)

    last_level = float(values[-1]) * 0.55 + w_mean_y * 0.45
    preds = []
    for h in range(1, horizon + 1):
        decay = 0.85 ** (h - 1)
        val = max(0.0, last_level + damped_slope * h * decay)
        preds.append(round(val, 2))
    return np.array(preds, dtype=float), max(std_err, float(np.mean(values)) * 0.08)


def compute_cash_flow_forecast(payload: AnalyticsPayload) -> ForecastResponse:
    df = _to_clean_df(payload)
    now = datetime.now(timezone.utc)
    base_year, base_month = now.year, now.month

    monthly_income_map: Dict[str, float] = {}
    monthly_expense_map: Dict[str, float] = {}

    if not df.empty:
        grouped = df.groupby(["month_key", "type"])["amount"].sum().reset_index()
        for _, row in grouped.iterrows():
            if row["type"] == "income":
                monthly_income_map[row["month_key"]] = float(row["amount"])
            elif row["type"] == "expense":
                monthly_expense_map[row["month_key"]] = float(row["amount"])

    sorted_months = sorted(set(monthly_income_map.keys()) | set(monthly_expense_map.keys()))
    income_series = np.array([monthly_income_map.get(m, 0.0) for m in sorted_months], dtype=float)
    expense_series = np.array([monthly_expense_map.get(m, 0.0) for m in sorted_months], dtype=float)

    pred_income, inc_std = _damped_linear_forecast(income_series, payload.horizon_months)
    pred_expense, exp_std = _damped_linear_forecast(expense_series, payload.horizon_months)

    # Map upcoming scheduled obligations into forecast months
    obligation_by_month: Dict[str, float] = {}
    upcoming_pressure_total = 0.0
    for ob in payload.upcoming_obligations:
        if ob.status.lower() == "paid":
            continue
        upcoming_pressure_total += float(ob.amount)
        m_key = ob.due_date[:7] if len(ob.due_date) >= 7 else f"{base_year}-{base_month:02d}"
        obligation_by_month[m_key] = obligation_by_month.get(m_key, 0.0) + float(ob.amount)

    running_balance = float(payload.current_cash_balance)
    series: List[ForecastMonthPoint] = []
    shortage_months: List[str] = []
    combined_std = float(np.sqrt(inc_std ** 2 + exp_std ** 2))
    avg_scale = max(float(np.mean(pred_income)) if len(pred_income) else 0.0, float(np.mean(pred_expense)) if len(pred_expense) else 0.0, 1.0)
    uncertainty_pct = round(min(45.0, max(8.0, (combined_std / avg_scale) * 100.0)), 1)
    confidence_pct = round(max(55.0, min(92.0, 95.0 - uncertainty_pct * 0.7)), 1)

    for idx in range(payload.horizon_months):
        yr, mo = _add_months(base_year, base_month, idx + 1)
        m_key = f"{yr}-{mo:02d}"
        label = f"{MONTH_NAMES[mo - 1]} {str(yr)[2:]}"

        ob_pressure = round(obligation_by_month.get(m_key, 0.0), 2)
        if idx == 0:
            # Include current-month unpaid obligations as immediate Month 1 pressure
            curr_key = f"{base_year}-{base_month:02d}"
            ob_pressure = round(ob_pressure + obligation_by_month.get(curr_key, 0.0), 2)

        exp_inc = round(float(pred_income[idx]), 2)
        exp_out = round(max(float(pred_expense[idx]), ob_pressure), 2)
        net = round(exp_inc - exp_out, 2)
        running_balance = round(running_balance + net, 2)

        # Uncertainty widens with sqrt(horizon step)
        band = round(combined_std * 1.28 * np.sqrt(idx + 1), 2)
        lower_bal = round(running_balance - band, 2)
        upper_bal = round(running_balance + band, 2)
        shortage_risk = running_balance < 0 or lower_bal < 0
        if shortage_risk:
            shortage_months.append(label)

        series.append(
            ForecastMonthPoint(
                month_key=m_key,
                label=label,
                expected_income=exp_inc,
                expected_expenses=exp_out,
                net_cash_flow=net,
                estimated_cash_balance=running_balance,
                lower_bound_balance=lower_bal,
                upper_bound_balance=upper_bal,
                upcoming_payment_pressure=ob_pressure,
                shortage_risk=shortage_risk,
            )
        )

    history_count = len(sorted_months)
    assumptions = [
        f"Statistical damped-trend model fitted on {history_count} historical month(s) of verified {payload.scope} ledger records (internal transfers excluded).",
        f"Upcoming payment pressure incorporates {len([o for o in payload.upcoming_obligations if o.status.lower() != 'paid'])} unpaid scheduled bill(s)/obligation(s) totaling {payload.currency} {upcoming_pressure_total:,.2f}.",
        f"Uncertainty bands represent an 80% confidence interval widening at sqrt(horizon) (+/-{uncertainty_pct}% baseline volatility).",
        "Forecast figures are statistical estimates only and do not guarantee future liquidity.",
    ]
    if payload.scope == "business" and payload.overdue_receivables > 0:
        assumptions.append(
            f"Excludes {payload.currency} {payload.overdue_receivables:,.2f} in overdue client receivables until payment is actually collected."
        )

    return ForecastResponse(
        model_name="Damped Weighted Linear Trend + Volatility Confidence Band (Pandas/NumPy)",
        is_estimate=True,
        disclaimer="ESTIMATE ONLY: Projected cash balances and flows are statistical forecasts derived from historical authorized workspace records and carry uncertainty.",
        workspace_id=payload.workspace_id,
        scope=payload.scope,
        currency=payload.currency,
        starting_cash_balance=round(float(payload.current_cash_balance), 2),
        horizon_months=payload.horizon_months,
        total_expected_income=round(float(np.sum(pred_income)), 2),
        total_expected_expenses=round(sum(pt.expected_expenses for pt in series), 2),
        ending_estimated_cash_balance=series[-1].estimated_cash_balance if series else round(float(payload.current_cash_balance), 2),
        shortage_months=shortage_months,
        upcoming_payment_pressure_total=round(upcoming_pressure_total, 2),
        confidence_level_pct=confidence_pct,
        uncertainty_margin_pct=uncertainty_pct,
        assumptions=assumptions,
        series=series,
    )


def compute_anomaly_detection(payload: AnalyticsPayload) -> AnomalyResponse:
    df = _to_clean_df(payload)
    expenses_df = df[df["type"] == "expense"].copy() if not df.empty else pd.DataFrame()
    anomalies: List[AnomalyItem] = []

    if expenses_df.empty:
        return AnomalyResponse(
            model_summary="Scikit-learn IsolationForest + Modified Z-Score + Duplicate Fingerprinting",
            workspace_id=payload.workspace_id,
            scope=payload.scope,
            currency=payload.currency,
            analyzed_transactions=0,
            anomalies=[],
        )

    # 1. Duplicate Transaction Fingerprinting (same amount, merchant/category within 3 days)
    seen_pairs = set()
    records = expenses_df.to_dict("records")
    for i in range(len(records)):
        for j in range(i + 1, len(records)):
            a, b = records[i], records[j]
            day_diff = abs((b["date"] - a["date"]).days)
            same_amount = abs(a["amount"] - b["amount"]) < 0.01
            same_target = (
                (a["merchant"] and a["merchant"].lower() == b["merchant"].lower())
                or (a["description"] and a["description"].lower() == b["description"].lower())
            )
            if day_diff <= 3 and same_amount and same_target and a["amount"] > 0:
                pair_key = tuple(sorted([a["id"], b["id"]]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                anomalies.append(
                    AnomalyItem(
                        id=f"anom-dup-{b['id']}",
                        transaction_id=str(b["id"]),
                        alert_type="POSSIBLE_DUPLICATE",
                        severity="HIGH",
                        algorithm="Duplicate Transaction Fingerprinting",
                        anomaly_score=0.91,
                        title=f"Possible Duplicate Expense: {b['merchant'] or b['description'] or b['category']}",
                        explanation=(
                            f"Two {payload.currency} {b['amount']:,.2f} expenses for "
                            f"{b['merchant'] or b['description'] or b['category']} occurred within {day_diff} day(s) "
                            f"({a['date_str']} and {b['date_str']}). Please review to confirm whether both charges are valid."
                        ),
                        detected_amount=round(float(b["amount"]), 2),
                        expected_amount=round(float(b["amount"]), 2),
                        category=str(b["category"]),
                        date=str(b["date_str"]),
                    )
                )

    # 2. Scikit-learn Isolation Forest + Modified Z-Score on expense amounts & day-of-month
    amounts = expenses_df["amount"].to_numpy(dtype=float)
    median_amt = float(np.median(amounts))
    mad = float(np.median(np.abs(amounts - median_amt)))
    mean_amt = float(np.mean(amounts))
    std_amt = float(np.std(amounts)) if len(amounts) > 1 else 0.0

    iso_flags = np.ones(len(expenses_df), dtype=int)
    iso_scores = np.zeros(len(expenses_df), dtype=float)
    if len(expenses_df) >= 5:
        cat_codes = expenses_df["category"].astype("category").cat.codes.to_numpy(dtype=float)
        day_of_month = expenses_df["date"].dt.day.to_numpy(dtype=float)
        features = np.column_stack([amounts, cat_codes, day_of_month])
        model = IsolationForest(
            n_estimators=100,
            contamination=min(0.2, max(0.08, 2.0 / len(expenses_df))),
            random_state=42,
        )
        iso_flags = model.fit_predict(features)
        raw_decision = model.decision_function(features)
        # Convert decision_function (lower = more anomalous) into 0..1 anomaly score
        iso_scores = np.clip(0.5 - raw_decision, 0.0, 1.0)

    flagged_tx_ids = {a.transaction_id for a in anomalies}
    for idx, rec in enumerate(records):
        amt = float(rec["amount"])
        mod_z = (0.6745 * (amt - median_amt) / mad) if mad > 0 else ((amt - mean_amt) / std_amt if std_amt > 0 else 0.0)
        is_iso_outlier = int(iso_flags[idx]) == -1 and amt > median_amt * 1.45
        is_stat_outlier = mod_z >= 2.6 and amt > median_amt * 1.6

        if (is_iso_outlier or is_stat_outlier) and str(rec["id"]) not in flagged_tx_ids:
            score = round(float(max(iso_scores[idx], min(0.98, abs(mod_z) / 5.0))), 2)
            severity = "CRITICAL" if score >= 0.85 or amt > median_amt * 3.5 else "HIGH" if score >= 0.65 else "MEDIUM"
            algo = (
                "Isolation Forest + Modified Z-Score"
                if (is_iso_outlier and is_stat_outlier)
                else "Scikit-learn Isolation Forest"
                if is_iso_outlier
                else "Modified Z-Score Statistical Outlier"
            )
            ratio = round(amt / max(median_amt, 1.0), 1)
            anomalies.append(
                AnomalyItem(
                    id=f"anom-amt-{rec['id']}",
                    transaction_id=str(rec["id"]),
                    alert_type="UNUSUAL_AMOUNT" if is_stat_outlier else "UNEXPECTED_PATTERN",
                    severity=severity,
                    algorithm=algo,
                    anomaly_score=score,
                    title=f"Unusual {rec['category']} Transaction ({ratio}x median)",
                    explanation=(
                        f"{rec['description'] or rec['merchant'] or rec['category']} ({payload.currency} {amt:,.2f}) "
                        f"is {ratio}x higher than your typical median expense ({payload.currency} {median_amt:,.2f}) "
                        f"and scored {score:.2f} via {algo}."
                    ),
                    detected_amount=round(amt, 2),
                    expected_amount=round(median_amt, 2),
                    category=str(rec["category"]),
                    date=str(rec["date_str"]),
                )
            )

    # 3. Sudden Category Expense Increases (latest month vs previous month)
    months = sorted(expenses_df["month_key"].unique())
    if len(months) >= 2:
        curr_m, prev_m = months[-1], months[-2]
        curr_cats = expenses_df[expenses_df["month_key"] == curr_m].groupby("category")["amount"].sum()
        prev_cats = expenses_df[expenses_df["month_key"] == prev_m].groupby("category")["amount"].sum()
        for cat, curr_val in curr_cats.items():
            prev_val = float(prev_cats.get(cat, 0.0))
            if prev_val > 0 and float(curr_val) >= prev_val * 1.3 and (float(curr_val) - prev_val) >= 500:
                pct = round(((float(curr_val) - prev_val) / prev_val) * 100.0, 1)
                anomalies.append(
                    AnomalyItem(
                        id=f"anom-cat-{curr_m}-{str(cat).lower().replace(' ', '-')}",
                        transaction_id=None,
                        alert_type="SUDDEN_EXPENSE_INCREASE",
                        severity="HIGH" if pct >= 50 else "MEDIUM",
                        algorithm="Period-over-Period Category Variance",
                        anomaly_score=round(min(0.95, pct / 100.0), 2),
                        title=f"Sudden {cat} Spend Increase (+{pct}%)",
                        explanation=(
                            f"{cat} spending rose from {payload.currency} {prev_val:,.2f} in {prev_m} to "
                            f"{payload.currency} {float(curr_val):,.2f} in {curr_m} (+{pct}%). Review recent entries in this category."
                        ),
                        detected_amount=round(float(curr_val), 2),
                        expected_amount=round(prev_val, 2),
                        category=str(cat),
                        date=f"{curr_m}-01",
                    )
                )

    severity_rank = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
    anomalies.sort(key=lambda a: (severity_rank[a.severity], -a.anomaly_score))

    return AnomalyResponse(
        model_summary="Scikit-learn IsolationForest + Modified Z-Score + Duplicate Fingerprinting + Category Spike Analysis",
        workspace_id=payload.workspace_id,
        scope=payload.scope,
        currency=payload.currency,
        analyzed_transactions=len(expenses_df),
        anomalies=anomalies[:25],
    )


def compute_smart_insights(payload: AnalyticsPayload) -> SmartInsightsResponse:
    df = _to_clean_df(payload)
    anom_res = compute_anomaly_detection(payload)
    insights: List[SmartInsightItem] = []

    # 1. Budget Overruns
    for b in payload.budgets:
        if b.limit_amount > 0 and b.spent_amount > b.limit_amount:
            over_by = round(b.spent_amount - b.limit_amount, 2)
            util = round((b.spent_amount / b.limit_amount) * 100.0, 1)
            insights.append(
                SmartInsightItem(
                    id=f"ins-budget-{b.id}",
                    category=b.category,
                    kind="BUDGET_OVERRUN",
                    severity="CRITICAL" if util >= 120 else "WARNING",
                    title=f"{b.category} Budget Exceeded ({util}% used)",
                    summary=(
                        f"{b.category} spent {payload.currency} {b.spent_amount:,.2f} against a limit of "
                        f"{payload.currency} {b.limit_amount:,.2f} (over by {payload.currency} {over_by:,.2f})."
                    ),
                    impact_amount=over_by,
                    recommendation=f"Cap discretionary {b.category} spend or confirm a revised budget target.",
                )
            )

    # 2. Surface top anomalies as Smart Insights (Duplicates, Unusual Expenses, Sudden Increases)
    for anom in anom_res.anomalies[:6]:
        kind_map = {
            "POSSIBLE_DUPLICATE": "POSSIBLE_DUPLICATE",
            "UNUSUAL_AMOUNT": "UNUSUAL_EXPENSE",
            "UNEXPECTED_PATTERN": "UNUSUAL_EXPENSE",
            "SUDDEN_EXPENSE_INCREASE": "EXPENSE_INCREASE",
        }
        insights.append(
            SmartInsightItem(
                id=f"ins-{anom.id}",
                category=anom.category,
                kind=kind_map[anom.alert_type],
                severity="CRITICAL" if anom.severity == "CRITICAL" else "WARNING",
                title=anom.title,
                summary=anom.explanation,
                impact_amount=round(abs(anom.detected_amount - anom.expected_amount) or anom.detected_amount, 2),
                recommendation="Review this alert in Anomaly Detection and mark as legitimate or suspicious.",
            )
        )

    # 3. Spending trend & savings/margin suggestion
    if not df.empty:
        expenses = df[df["type"] == "expense"]
        incomes = df[df["type"] == "income"]
        total_inc = float(incomes["amount"].sum())
        total_exp = float(expenses["amount"].sum())
        if not expenses.empty:
            top_cat_series = expenses.groupby("category")["amount"].sum().sort_values(ascending=False)
            top_cat = str(top_cat_series.index[0])
            top_val = float(top_cat_series.iloc[0])
            share = round((top_val / max(total_exp, 1.0)) * 100.0, 1)
            insights.append(
                SmartInsightItem(
                    id="ins-top-spend-trend",
                    category=top_cat,
                    kind="SPENDING_TREND",
                    severity="INFO",
                    title=f"Primary Spend Driver: {top_cat} ({share}% of outflow)",
                    summary=(
                        f"{top_cat} accounts for {payload.currency} {top_val:,.2f} ({share}%) of total analyzed "
                        f"{payload.scope} expenses ({payload.currency} {total_exp:,.2f})."
                    ),
                    impact_amount=round(top_val * 0.1, 2),
                    recommendation=f"A 10% optimization in {top_cat} could retain {payload.currency} {top_val * 0.1:,.2f}.",
                )
            )
        if total_inc > 0:
            net_rate = round(((total_inc - total_exp) / total_inc) * 100.0, 1)
            insights.append(
                SmartInsightItem(
                    id="ins-net-retention",
                    category="Cash Flow",
                    kind="SUGGESTION",
                    severity="WARNING" if net_rate < 15 else "INFO",
                    title=(
                        f"{'Savings Rate' if payload.scope == 'personal' else 'Operating Margin'}: {net_rate}%"
                    ),
                    summary=(
                        f"Analyzed inflows of {payload.currency} {total_inc:,.2f} vs outflows of "
                        f"{payload.currency} {total_exp:,.2f} produced a net surplus of "
                        f"{payload.currency} {total_inc - total_exp:,.2f}."
                    ),
                    impact_amount=round(max(0.0, total_inc - total_exp), 2),
                    recommendation=(
                        "Target at least 20% net retention by trimming top discretionary categories."
                        if net_rate < 20
                        else "Maintain current discipline and allocate surplus toward reserves or goals."
                    ),
                )
            )

    return SmartInsightsResponse(
        workspace_id=payload.workspace_id,
        scope=payload.scope,
        currency=payload.currency,
        insights=insights,
    )
