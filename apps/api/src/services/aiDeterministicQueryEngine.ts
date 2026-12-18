import {
  computeBusinessVerifiedSummary,
  computePersonalVerifiedSummary,
  type BusinessWorkspaceContext,
  type PersonalWorkspaceContext,
  type ProposedFinancialAction,
} from './aiFinanceTools';

export interface DeterministicQueryMatch {
  intent:
    | 'monthly_spending'
    | 'top_categories'
    | 'expense_comparison'
    | 'financial_position'
    | 'upcoming_payments'
    | 'budget_suggestion'
    | 'savings_improvement'
    | 'business_pnl'
    | 'business_expense_changes'
    | 'business_receivables'
    | 'business_position'
    | 'business_upcoming_payables'
    | 'business_budget_suggestion';
  reply: string;
  toolsExecuted: string[];
  verifiedMetrics: Array<{ label: string; value: string }>;
  proposedAction?: ProposedFinancialAction;
}

function fmtMoney(amount: number, currency: string): string {
  const sym =
    currency === 'INR'
      ? '₹'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : `${currency} `;
  const formatted =
    currency === 'INR'
      ? Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : Math.abs(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${amount < 0 ? '-' : ''}${sym}${formatted}`;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

function isPersonalPromptOutOfScope(lower: string): boolean {
  return matchesAny(lower, [
    /\b(write|draft|compose)\b.*\b(email|letter|memo|essay|contract|policy|pitch)\b/,
    /\b(stock|crypto|bitcoin|mutual fund|index fund|gold|real estate)\b.*\b(buy|sell|invest|pick|recommend|forecast|compare)\b/,
    /\b(tax strategy|estate planning|macro|interest rate|inflation outlook|geopolitic|series a|valuation)\b/,
  ]);
}

function isBusinessPromptOutOfScope(lower: string): boolean {
  return matchesAny(lower, [
    /\b(write|draft|compose)\b.*\b(email|letter|memo|contract|policy|pitch deck|board deck)\b/,
    /\b(macro|interest rate|inflation outlook|geopolitic|series a|valuation multiple|m&a)\b/,
    /\b(predict|forecast)\b.*\b(next year|5 year|2027|2028|macro|market)\b/,
  ]);
}

/**
 * Pure deterministic query engine over strictly isolated Personal OR Business workspace data.
 * Returns null for open-ended/advanced prompts that require live Gemini reasoning.
 */
export function runDeterministicFinancialQuery(
  context: PersonalWorkspaceContext | BusinessWorkspaceContext,
  rawMessage: string,
  ref = new Date()
): DeterministicQueryMatch | null {
  const lower = rawMessage.trim().toLowerCase();
  if (!lower) return null;

  if (context.scope === 'personal') {
    if (isPersonalPromptOutOfScope(lower)) return null;
    return runPersonalDeterministicQuery(context, lower, ref);
  }

  if (isBusinessPromptOutOfScope(lower)) return null;
  return runBusinessDeterministicQuery(context, lower, ref);
}

function runPersonalDeterministicQuery(
  ctx: PersonalWorkspaceContext,
  lower: string,
  ref: Date
): DeterministicQueryMatch | null {
  const s = computePersonalVerifiedSummary(ctx, ref);
  const ccy = s.currency;
  const baseMetrics = [
    { label: 'Month Income', value: fmtMoney(s.monthlyIncome, ccy) },
    { label: 'Month Spend', value: fmtMoney(s.monthlyExpenses, ccy) },
    { label: 'Net Worth', value: fmtMoney(s.netWorth, ccy) },
  ];

  // 1. Compare expenses with last month
  if (
    matchesAny(lower, [
      /compare.*(expense|spend|month)/,
      /(expense|spend).*last month/,
      /vs\.?\s*(last|previous)\s*month/,
      /month[- ]over[- ]month/,
      /compared (with|to) (last|previous)/,
    ])
  ) {
    const direction =
      s.expenseDelta > 0 ? 'higher' : s.expenseDelta < 0 ? 'lower' : 'unchanged';
    const deltaText =
      s.prevMonthlyExpenses > 0
        ? `${fmtMoney(Math.abs(s.expenseDelta), ccy)} (${Math.abs(s.expenseDeltaPct)}%) ${direction} than ${s.previousMonth}`
        : `No expenses were recorded in ${s.previousMonth} for a percentage comparison`;

    const categoryLines = s.topCategories.slice(0, 4).map((c) => {
      const diff = round2(c.amount - c.previousMonthAmount);
      const sign = diff > 0 ? '+' : '';
      return `- **${c.category}**: ${fmtMoney(c.amount, ccy)} (${sign}${fmtMoney(diff, ccy)} vs ${s.previousMonth})`;
    });

    return {
      intent: 'expense_comparison',
      toolsExecuted: ['get_personal_spending_summary'],
      verifiedMetrics: [
        { label: `Spend (${s.currentMonth})`, value: fmtMoney(s.monthlyExpenses, ccy) },
        { label: `Spend (${s.previousMonth})`, value: fmtMoney(s.prevMonthlyExpenses, ccy) },
        { label: 'Change', value: `${s.expenseDelta > 0 ? '+' : ''}${fmtMoney(s.expenseDelta, ccy)}` },
      ],
      reply: [
        `### Expense Comparison (${s.currentMonth} vs ${s.previousMonth})`,
        `- **Current Month Spend**: ${fmtMoney(s.monthlyExpenses, ccy)}`,
        `- **Previous Month Spend**: ${fmtMoney(s.prevMonthlyExpenses, ccy)}`,
        `- **Difference**: ${deltaText}.`,
        ...(categoryLines.length > 0 ? ['', '### Top Category Changes', ...categoryLines] : []),
      ].join('\n'),
    };
  }

  // 2. Highest expense categories
  if (
    matchesAny(lower, [
      /(highest|top|biggest|largest|main).*expense|categor/,
      /where.*(money|spend|spending).*go/,
      /spending breakdown/,
      /expense breakdown/,
    ])
  ) {
    if (s.topCategories.length === 0) {
      return {
        intent: 'top_categories',
        toolsExecuted: ['get_personal_spending_summary'],
        verifiedMetrics: baseMetrics,
        reply: [
          `### Top Expense Categories (${s.currentMonth})`,
          'No non-transfer expense transactions are recorded for the current period yet.',
        ].join('\n'),
      };
    }

    const totalTop = s.topCategories.reduce((acc, item) => acc + item.amount, 0);
    const lines = s.topCategories.slice(0, 5).map((item, idx) => {
      const share = totalTop > 0 ? ((item.amount / totalTop) * 100).toFixed(1) : '0.0';
      return `${idx + 1}. **${item.category}**: ${fmtMoney(item.amount, ccy)} (${share}%)`;
    });

    return {
      intent: 'top_categories',
      toolsExecuted: ['get_personal_spending_summary'],
      verifiedMetrics: [
        { label: 'Top Category', value: s.topCategories[0].category },
        { label: 'Top Spend', value: fmtMoney(s.topCategories[0].amount, ccy) },
        { label: 'Month Spend', value: fmtMoney(s.monthlyExpenses, ccy) },
      ],
      reply: [
        `### Highest Expense Categories (${s.workspaceName})`,
        ...lines,
        '',
        `Total recorded expenses in ${s.currentMonth}: **${fmtMoney(s.monthlyExpenses, ccy)}**.`,
      ].join('\n'),
    };
  }

  // 3. Upcoming payments / bills
  if (
    matchesAny(lower, [
      /upcoming.*(payment|bill|due|obligation)/,
      /(bills|payments).*due/,
      /pending bills?/,
      /what.*pay.*soon/,
      /recurring.*payment/,
    ])
  ) {
    const billsSorted = [...s.upcomingBills].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const lines =
      billsSorted.length > 0
        ? billsSorted
            .slice(0, 8)
            .map((b) => `- **${b.title}**: ${fmtMoney(b.amount, ccy)} · Due ${b.dueDate} (${b.status})`)
        : ['No unpaid upcoming bills are recorded in your Personal workspace.'];

    return {
      intent: 'upcoming_payments',
      toolsExecuted: ['get_personal_upcoming_payments'],
      verifiedMetrics: [
        { label: 'Unpaid Bills', value: String(billsSorted.length) },
        { label: 'Total Due', value: fmtMoney(s.upcomingBillsTotal, ccy) },
        { label: 'Liquid Cash', value: fmtMoney(s.liquidCash, ccy) },
      ],
      reply: [
        `### Upcoming Personal Payments`,
        ...lines,
        ...(billsSorted.length > 0
          ? ['', `Total unpaid bills: **${fmtMoney(s.upcomingBillsTotal, ccy)}** vs liquid cash of **${fmtMoney(s.liquidCash, ccy)}**.`]
          : []),
      ].join('\n'),
    };
  }

  // 4. Suggest a monthly budget
  if (
    matchesAny(lower, [
      /suggest.*budget/,
      /budget.*(plan|recommend|suggestion|target)/,
      /create.*monthly budget/,
      /how should i budget/,
    ])
  ) {
    const topEntry = s.topCategories[0];
    const focusCat = topEntry?.category ?? 'Discretionary';
    const baseSpend = topEntry?.amount ?? 0;
    const hasIncome = s.monthlyIncome > 0;
    const needs50 = round2(s.monthlyIncome * 0.5);
    const wants30 = round2(s.monthlyIncome * 0.3);
    const savings20 = round2(s.monthlyIncome * 0.2);

    const proposedLimit =
      baseSpend > 0 ? Math.max(500, Math.round((baseSpend * 0.88) / 100) * 100) : 0;
    const savingsGain = baseSpend > 0 ? round2(Math.max(0, baseSpend - proposedLimit)) : 0;

    const lines = [
      `### Suggested Monthly Budget (${s.currentMonth})`,
      hasIncome
        ? `- Based on your verified monthly income of **${fmtMoney(s.monthlyIncome, ccy)}** (50/30/20 rule):`
        : '- No monthly income is recorded yet for the current month; using recorded expense categories only:',
      ...(hasIncome
        ? [
            `  - **Essentials (50%)**: ${fmtMoney(needs50, ccy)}`,
            `  - **Lifestyle / Wants (30%)**: ${fmtMoney(wants30, ccy)}`,
            `  - **Savings & Goals (20%)**: ${fmtMoney(savings20, ccy)}`,
          ]
        : []),
      ...(proposedLimit > 0
        ? [
            '',
            `- Highest category is **${focusCat}** at **${fmtMoney(baseSpend, ccy)}**. Setting a monthly cap of **${fmtMoney(proposedLimit, ccy)}** (~12% reduction) could save **${fmtMoney(savingsGain, ccy)}/month**.`,
          ]
        : ['', '- Record income and expense transactions to generate a category-level cap recommendation.']),
    ];

    const proposedAction: ProposedFinancialAction | undefined =
      topEntry && proposedLimit > 0
        ? {
            actionType: 'UPDATE_BUDGET_LIMIT',
            scope: 'personal',
            workspaceId: ctx.workspaceId,
            category: focusCat,
            proposedLimit,
            currency: ccy,
            title: `Set ${focusCat} monthly cap to ${fmtMoney(proposedLimit, ccy)}`,
            impactSummary: `Estimated savings of ${fmtMoney(savingsGain, ccy)}/month`,
            requiresConfirmation: true,
          }
        : undefined;

    return {
      intent: 'budget_suggestion',
      toolsExecuted: ['get_personal_budget_recommendation'],
      verifiedMetrics: hasIncome
        ? [
            { label: 'Needs (50%)', value: fmtMoney(needs50, ccy) },
            { label: 'Wants (30%)', value: fmtMoney(wants30, ccy) },
            { label: 'Savings (20%)', value: fmtMoney(savings20, ccy) },
          ]
        : baseMetrics,
      reply: lines.join('\n'),
      ...(proposedAction ? { proposedAction } : {}),
    };
  }

  // 5. How can I improve my savings?
  if (
    matchesAny(lower, [
      /improve.*saving/,
      /save more/,
      /increase.*saving/,
      /boost.*saving/,
      /savings? (tip|plan|advice|rate)/,
    ])
  ) {
    const topCat = s.topCategories[0];
    const trim10 = topCat ? round2(topCat.amount * 0.1) : 0;
    const targetSavings = round2(Math.max(0, s.monthlyIncome * 0.2));
    const gap = round2(Math.max(0, targetSavings - Math.max(0, s.netSavings)));

    const lines = [
      `### Savings Improvement Plan (${s.currentMonth})`,
      `- **Current Monthly Net Savings**: ${fmtMoney(s.netSavings, ccy)} (${s.savingsRatePct}% of income)`,
      `- **20% Savings Benchmark**: ${fmtMoney(targetSavings, ccy)}${gap > 0 ? ` (gap of ${fmtMoney(gap, ccy)}/month)` : ' (target met)'}`,
      ...(topCat
        ? [`- **Quick Win**: Reducing **${topCat.category}** (${fmtMoney(topCat.amount, ccy)}) by 10% frees up **${fmtMoney(trim10, ccy)}/month**.`]
        : ['- Add categorized expense transactions to highlight specific savings levers.']),
      ...(s.upcomingBillsTotal > 0
        ? [`- **Cash Buffer**: Keep at least **${fmtMoney(s.upcomingBillsTotal, ccy)}** reserved for upcoming unpaid bills.`]
        : []),
      ...(s.goals.length > 0
        ? [`- **Active Goals**: ${s.goals.length} savings goal${s.goals.length > 1 ? 's' : ''} tracked in your workspace.`]
        : []),
    ];

    return {
      intent: 'savings_improvement',
      toolsExecuted: ['get_personal_financial_position', 'get_personal_spending_summary'],
      verifiedMetrics: [
        { label: 'Net Savings', value: fmtMoney(s.netSavings, ccy) },
        { label: 'Savings Rate', value: `${s.savingsRatePct}%` },
        { label: 'Liquid Cash', value: fmtMoney(s.liquidCash, ccy) },
      ],
      reply: lines.join('\n'),
    };
  }

  // 6. Financial position / net worth summary
  if (
    matchesAny(lower, [
      /summari[sz]e.*financial position/,
      /financial position/,
      /net worth/,
      /financial summary/,
      /overview of my finances/,
      /summari[sz]e my finances/,
    ])
  ) {
    return {
      intent: 'financial_position',
      toolsExecuted: ['get_personal_financial_position'],
      verifiedMetrics: baseMetrics,
      reply: [
        `### Personal Financial Position (${s.workspaceName})`,
        `- **Net Worth**: ${fmtMoney(s.netWorth, ccy)} (Assets ${fmtMoney(s.totalAssets, ccy)} minus Liabilities ${fmtMoney(s.totalLiabilities, ccy)})`,
        `- **Liquid Cash**: ${fmtMoney(s.liquidCash, ccy)}`,
        `- **${s.currentMonth} Cash Flow**: Income ${fmtMoney(s.monthlyIncome, ccy)} · Expenses ${fmtMoney(s.monthlyExpenses, ccy)} · Net ${fmtMoney(s.netSavings, ccy)} (${s.savingsRatePct}% savings rate)`,
        `- **Upcoming Unpaid Bills**: ${s.upcomingBills.length} bill${s.upcomingBills.length === 1 ? '' : 's'} totaling ${fmtMoney(s.upcomingBillsTotal, ccy)}`,
        `- **Active Savings Goals**: ${s.goals.length}`,
      ].join('\n'),
    };
  }

  // 7. How much did I spend this month?
  if (
    matchesAny(lower, [
      /how much.*spend/,
      /(monthly|this month).*spend/,
      /total spend(ing)?/,
      /how much.*spent/,
      /expenses? this month/,
    ])
  ) {
    const topLine = s.topCategories[0]
      ? `Top category: **${s.topCategories[0].category}** (${fmtMoney(s.topCategories[0].amount, ccy)}).`
      : 'No categorized expenses are recorded for this month yet.';

    return {
      intent: 'monthly_spending',
      toolsExecuted: ['get_personal_spending_summary'],
      verifiedMetrics: [
        { label: `Spend (${s.currentMonth})`, value: fmtMoney(s.monthlyExpenses, ccy) },
        { label: 'Month Income', value: fmtMoney(s.monthlyIncome, ccy) },
        { label: 'Net Savings', value: fmtMoney(s.netSavings, ccy) },
      ],
      reply: [
        `### Monthly Spending Summary (${s.currentMonth})`,
        `- **Total Expenses**: ${fmtMoney(s.monthlyExpenses, ccy)}`,
        `- **Total Income**: ${fmtMoney(s.monthlyIncome, ccy)}`,
        `- **Net Cash Flow**: ${fmtMoney(s.netSavings, ccy)}`,
        `- ${topLine}`,
      ].join('\n'),
    };
  }

  return null;
}

function runBusinessDeterministicQuery(
  ctx: BusinessWorkspaceContext,
  lower: string,
  ref: Date
): DeterministicQueryMatch | null {
  const b = computeBusinessVerifiedSummary(ctx, ref);
  const ccy = b.currency;

  // 1. Overdue invoices & customer receivables
  if (
    matchesAny(lower, [
      /overdue.*invoice/,
      /invoice.*overdue/,
      /unpaid.*invoice/,
      /invoice.*unpaid/,
      /customers? owe/,
      /receivable/,
      /who owes/,
    ])
  ) {
    const list = b.overdueInvoices.length > 0 ? b.overdueInvoices : ctx.invoices.filter((i) => i.balanceDue > 0);
    const lines =
      list.length > 0
        ? list
            .slice(0, 6)
            .map(
              (inv) =>
                `- **${inv.invoiceNumber}** (${inv.customerName}): ${fmtMoney(inv.balanceDue, ccy)} due ${inv.dueDate} (${inv.status})`
            )
        : ['No open or overdue customer invoices are recorded.'];

    return {
      intent: 'business_receivables',
      toolsExecuted: ['get_business_overdue_invoices_and_receivables'],
      verifiedMetrics: [
        { label: 'Open Receivables', value: fmtMoney(b.totalReceivables, ccy) },
        { label: 'Overdue Amount', value: fmtMoney(b.overdueReceivables, ccy) },
        { label: 'Open Invoices', value: String(b.openInvoiceCount) },
      ],
      reply: [
        `### Receivables & Overdue Invoices (${b.workspaceName})`,
        `- **Total Open Receivables**: ${fmtMoney(b.totalReceivables, ccy)} across ${b.openInvoiceCount} invoice${b.openInvoiceCount === 1 ? '' : 's'}`,
        `- **Overdue Amount**: ${fmtMoney(b.overdueReceivables, ccy)}`,
        '',
        ...lines,
      ].join('\n'),
    };
  }

  // 2. Which expense category increased? / top expenses
  if (
    matchesAny(lower, [
      /expense.*(increase|grew|change|compare|categor|highest|top)/,
      /which.*expense/,
      /compare.*expense/,
      /cost.*increase/,
    ])
  ) {
    const topCats = b.expenseCategories.slice(0, 5);
    const lines =
      topCats.length > 0
        ? topCats.map((c) => {
            const sign = c.increaseAmount > 0 ? '+' : '';
            return `- **${c.category}**: ${fmtMoney(c.currentAmount, ccy)} (${sign}${fmtMoney(c.increaseAmount, ccy)} vs ${b.previousMonth})`;
          })
        : ['No expense transactions recorded for the current or previous month yet.'];

    return {
      intent: 'business_expense_changes',
      toolsExecuted: ['get_business_expense_changes'],
      verifiedMetrics: [
        { label: `Expenses (${b.currentMonth})`, value: fmtMoney(b.monthlyExpenses, ccy) },
        { label: `Expenses (${b.previousMonth})`, value: fmtMoney(b.prevExpenses, ccy) },
        { label: 'Cash Balance', value: fmtMoney(b.cashBalance, ccy) },
      ],
      reply: [
        `### Business Expense Changes (${b.currentMonth} vs ${b.previousMonth})`,
        ...lines,
      ].join('\n'),
    };
  }

  // 3. Upcoming vendor payables
  if (
    matchesAny(lower, [
      /upcoming.*(payment|bill|payable)/,
      /vendor bills?/,
      /payables?/,
    ])
  ) {
    const lines =
      b.openPayables.length > 0
        ? b.openPayables
            .slice(0, 6)
            .map((p) => `- **${p.title}**: ${fmtMoney(p.amount, ccy)} · Due ${p.dueDate} (${p.status})`)
        : ['No unpaid vendor bills are currently recorded.'];

    return {
      intent: 'business_upcoming_payables',
      toolsExecuted: ['get_business_overdue_invoices_and_receivables'],
      verifiedMetrics: [
        { label: 'Total Payables', value: fmtMoney(b.totalPayables, ccy) },
        { label: 'Open Bills', value: String(b.openPayables.length) },
        { label: 'Cash Balance', value: fmtMoney(b.cashBalance, ccy) },
      ],
      reply: [
        `### Upcoming Vendor Payables (${b.workspaceName})`,
        ...lines,
        '',
        `Total payables: **${fmtMoney(b.totalPayables, ccy)}** vs cash balance of **${fmtMoney(b.cashBalance, ccy)}**.`,
      ].join('\n'),
    };
  }

  // 4. Budget suggestion for business
  if (matchesAny(lower, [/suggest.*budget/, /budget.*(plan|target)/, /reduce.*cost|expense/])) {
    const top = [...b.expenseCategories].sort((x, y) => y.currentAmount - x.currentAmount)[0];
    const proposedLimit =
      top && top.currentAmount > 0
        ? Math.max(1000, Math.round((top.currentAmount * 0.9) / 100) * 100)
        : 0;

    return {
      intent: 'business_budget_suggestion',
      toolsExecuted: ['get_business_profit_and_loss', 'get_business_expense_changes'],
      verifiedMetrics: [
        { label: 'Month Revenue', value: fmtMoney(b.monthlyRevenue, ccy) },
        { label: 'Month Expenses', value: fmtMoney(b.monthlyExpenses, ccy) },
        { label: 'Operating Margin', value: `${b.monthlyMarginPct}%` },
      ],
      reply: [
        `### Operating Budget Recommendation (${b.workspaceName})`,
        `- **Current Month Revenue**: ${fmtMoney(b.monthlyRevenue, ccy)}`,
        `- **Current Month Expenses**: ${fmtMoney(b.monthlyExpenses, ccy)} (Margin: ${b.monthlyMarginPct}%)`,
        ...(top && proposedLimit > 0
          ? [`- Largest expense category is **${top.category}** at **${fmtMoney(top.currentAmount, ccy)}**. Targeting a cap of **${fmtMoney(proposedLimit, ccy)}** (~10% reduction) improves monthly profit by **${fmtMoney(round2(top.currentAmount - proposedLimit), ccy)}**.`]
          : ['- Record categorized operating expenses to generate category-level budget targets.']),
      ].join('\n'),
    };
  }

  // 5. Business profit, revenue, or monthly P&L
  if (
    matchesAny(lower, [
      /profit/,
      /revenue/,
      /p&l|profit and loss/,
      /how much.*(earn|spend|expense).*month/,
      /margin/,
    ])
  ) {
    return {
      intent: 'business_pnl',
      toolsExecuted: ['get_business_profit_and_loss'],
      verifiedMetrics: [
        { label: 'Month Revenue', value: fmtMoney(b.monthlyRevenue, ccy) },
        { label: 'Month Profit', value: fmtMoney(b.monthlyProfit, ccy) },
        { label: 'Margin', value: `${b.monthlyMarginPct}%` },
      ],
      reply: [
        `### Profit & Loss Summary (${b.workspaceName} · ${b.currentMonth})`,
        `- **Revenue**: ${fmtMoney(b.monthlyRevenue, ccy)} (prior month: ${fmtMoney(b.prevRevenue, ccy)})`,
        `- **Operating Expenses**: ${fmtMoney(b.monthlyExpenses, ccy)} (prior month: ${fmtMoney(b.prevExpenses, ccy)})`,
        `- **Net Profit**: ${fmtMoney(b.monthlyProfit, ccy)} (${b.monthlyMarginPct}% margin)`,
        `- **Cash Balance**: ${fmtMoney(b.cashBalance, ccy)}`,
      ].join('\n'),
    };
  }

  // 6. Business performance / financial position summary
  if (
    matchesAny(lower, [
      /performance summary/,
      /financial position/,
      /business summary/,
      /summari[sz]e.*business/,
      /overview/,
    ])
  ) {
    return {
      intent: 'business_position',
      toolsExecuted: ['get_business_profit_and_loss', 'get_business_overdue_invoices_and_receivables'],
      verifiedMetrics: [
        { label: 'Month Revenue', value: fmtMoney(b.monthlyRevenue, ccy) },
        { label: 'Month Profit', value: fmtMoney(b.monthlyProfit, ccy) },
        { label: 'Open Receivables', value: fmtMoney(b.totalReceivables, ccy) },
      ],
      reply: [
        `### Business Financial Position (${b.workspaceName})`,
        `- **${b.currentMonth} Revenue**: ${fmtMoney(b.monthlyRevenue, ccy)} · **Expenses**: ${fmtMoney(b.monthlyExpenses, ccy)} · **Profit**: ${fmtMoney(b.monthlyProfit, ccy)} (${b.monthlyMarginPct}%)`,
        `- **Cash Balance**: ${fmtMoney(b.cashBalance, ccy)}`,
        `- **Open Receivables**: ${fmtMoney(b.totalReceivables, ccy)} (${fmtMoney(b.overdueReceivables, ccy)} overdue)`,
        `- **Vendor Payables**: ${fmtMoney(b.totalPayables, ccy)}`,
      ].join('\n'),
    };
  }

  return null;
}

/**
 * Formats a clearly labeled, honest database-powered fallback message.
 * Never claims the response was generated by Gemini AI.
 */
export function formatDatabaseFallbackReply(match: DeterministicQueryMatch): string {
  return [
    'Verified Database Summary — AI model is temporarily unavailable; these figures were calculated directly from your FinTrack ledger records (not AI-generated).',
    '',
    match.reply,
  ].join('\n');
}
