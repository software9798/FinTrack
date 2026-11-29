# FinTrack Architecture Overview

**FinTrack — Manage. Plan. Grow.**  
Personal & Business Finance Management System

## Monorepo Folder Structure

```text
/apps
  /web                    # Frontend application (React, TypeScript, Tailwind CSS, shadcn/ui, Recharts, Lucide)
    /src
      /components
        /ui               # Reusable shadcn/ui primitives (Button, Card, Dialog, Input, Progress, Switch, Tabs)
        /brand            # FinTrackLogo, AI Assistant Robot vector artwork, Profile avatar
        /layout           # Responsive AppShell (Sidebar, Top Header, Workspace Switcher, Mobile Drawer)
        /dashboard        # 8 Personal Finance Dashboard modules (Net Worth, Health Score, AI Assistant, Charts, Goals, Transactions, Bills)
        /modals           # Zod-validated dialogs (Add Transaction, Add Savings Goal, Contribute Goal)
      /data               # Clearly labeled demonstration financial dataset (Phase 1)
      /hooks              # FinanceStore context & state mutations
      /pages              # All 24 application routes (Personal, Business, AI & Insights, System, Auth)
      /services           # Typed REST API client ready for Express + Prisma wiring
      /types              # Shared TypeScript domain interfaces
      /utils              # Pure financial calculations & INR currency formatters + unit tests
  /api                    # Logically separated Express.js REST API layer
    /prisma
      /schema.prisma      # MySQL Prisma ORM schema blueprint (deferred connection)
    /src
      /routes             # Versioned REST endpoints (/api/v1/*)
      /validators         # Shared Zod schemas + unit tests
      /server.ts          # Standalone Express server entrypoint
/services
  /ai
    /financeAssistant.ts  # AI Personal Finance Assistant analysis & recommendation engine + unit tests
/docs
  /ARCHITECTURE.md        # System documentation
```

## Phase 1 Data Policy

All balances, transactions, goals, bills, and charts use clearly labeled **Demonstration Data**.  
Every widget reads through the typed `financeApiClient` and `useFinanceStore` interfaces so switching to live Express + Prisma MySQL endpoints requires only swapping the adapter layer.
