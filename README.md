# Bakery Manager — Full-Stack Multi-Role Operations Platform

[![CI](https://github.com/Shashank7933/bakery-management-system/actions/workflows/ci.yml/badge.svg)](https://github.com/Shashank7933/bakery-management-system/actions/workflows/ci.yml)

A calm, production-hardened **bakery operations, inventory, POS, delivery, QA/HACCP, and financial ledger platform** built as a TypeScript monorepo (`apps/web`, `apps/mobile`, `packages/shared`, **Supabase PostgreSQL**).

Designed around a warm-graphite & crust-amber daily ledger aesthetic with strict database-level **Row Level Security (RLS)** across **10 operational roles** and **27 Admin routes**.

> **Docs:** [Complete Changelog PDF (`23–30 Dec 2026`)](docs/Bakery_Manager_Complete_Changelog.pdf) · [Workflows & Permissions](docs/architecture/workflows.md) · [Pull Request #1 (Redesign & Hardening)](https://github.com/Shashank7933/bakery-management-system/pull/1)

---

## Screenshots

| Admin Console — Live Security & Operations | Accounts Manager — Monthly P&L Cockpit |
| --- | --- |
| ![Admin Console](docs/screenshots/admin-dashboard.png) | ![Accounts Dashboard](docs/screenshots/accounts-dashboard.png) |

| Reports & Analytics — P&L Statement | Hygiene, HACCP & CCP Logs |
| --- | --- |
| ![Reports P&L](docs/screenshots/reports-pnl.png) | ![Hygiene & CCP](docs/screenshots/hygiene-ccp.png) |

### Append-Only Audit Log (`/audit-log`)
![Audit Log](docs/screenshots/audit-log.png)

---

## Highlights

### Security & Database Hardening (Supabase PostgreSQL)
| Metric | Verified Result |
| --- | --- |
| **Row Level Security (RLS)** | **`26 / 26`** `public` tables enabled · **`60`** active policies |
| **Security-invoker views** | **`3 / 3`** (`batch_stock`, `finished_stock`, `pantry`) |
| **Exposed RPCs / triggers** | **`0`** anon/PUBLIC-executable RPCs · **`0`** trigger functions exposed |
| **Foreign key indexing** | **`0`** `unindexed_foreign_keys` (28 covering B-tree indexes added) |
| **RLS initplan warnings** | **`0`** `auth_rls_initplan` (15 policies rewritten with `(select auth.uid())`) |
| **Audit trail** | Append-only `public.audit_logs` (`SELECT` only for Admin/Owner; writes revoked from clients) with triggers on `profiles`, `salary_records`, and `expenses` |
| **HTTP security headers** | `CSP-Report-Only`, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`, and immutable asset caching in `vercel.json` & `public/_headers` |

### Performance & Resilience
- **Bundle splitting:** Lazy-loaded role dashboards and heavy routes with `vendor` and `supabase` manual chunks — main bundle dropped from **`1,186.58 kB` → `280.47 kB` (`83.91 kB` gzip)** with zero Vite warnings.
- **Fault tolerance:** `ErrorBoundary` + custom `404` page, **15-second `AbortController` timeout** on Supabase requests, POS double-tap submission guard, debounced searches, progressive `.range()` pagination, and loading skeletons.
- **Motion & craft:** Zero-dependency `Motion.tsx` primitives (`AnimatedNumber`, `SlidingTabs`, `Accordion`, `MorphIcon`, `UndoToast`, `.ledger-press`) with `prefers-reduced-motion` support. Typography pairs **Instrument Sans** with **JetBrains Mono** (`tabular-nums`).

---

## 10 Operational Roles

| Role | Focus & Key Capabilities |
| --- | --- |
| **Owner** | Executive read-only cockpit, P&L overview, reports, approvals visibility, Audit Log |
| **Main Admin** | Full **27-route** workspace, live PostgreSQL security matrix, team & role management, Audit Log |
| **General Manager** | Cross-department approvals (bake, recipe change, purchase), complaints resolution inbox, reports |
| **Accounts Manager** | Monthly P&L, Counter Sales Monitor, department expense approval queue, supplier dues & payments, salary delivery tracking, CSV exports |
| **Delivery Manager** | Orders & Dispatch, batch loading & run sheets, B2B standing-order customers, COD handover reconciliation, crate tracker, Delivery Metrics |
| **Counter Manager** | Fast thermal-receipt POS billing, cash closing & variance reconciliation, display stock, bake requests, sales history |
| **Kitchen Manager** | Production batch logging (server-side FEFO ingredient deduction), bake request queue, recipe change requests |
| **Pantry Manager** | Ingredient batches, low-stock & expiry alerts, stock-in / waste logs, physical count modal, purchase requests |
| **Quality Manager** | Daily GMP checklists, cold-chain / baking CCP temperature logs, batch QA inspections (auto-quarantine on Hold/Fail), allergens & labels, FSSAI compliance |
| **Staff (Worker)** | Read-only personal login to inspect assigned bake requests and personal salary status |

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    Web["Web App (apps/web)\nReact 19 · Vite 6 · Tailwind v4"]
    Mob["Mobile App (apps/mobile)\nExpo · React Native · OTA Updates"]
  end
  Shared["@bakery/shared\nTypes · Role Matrix · Units · Utils"]
  subgraph Supabase["Supabase Backend"]
    Auth["Supabase Auth (JWT)"]
    DB["PostgreSQL (26 Tables · 60 RLS Policies)"]
    RPC["SECURITY DEFINER RPCs\n(FEFO, P&L, Security Matrix, QA)"]
    Audit["Append-Only audit_logs"]
  end

  Web --> Shared
  Mob --> Shared
  Web --> Auth
  Mob --> Auth
  Web --> DB
  Mob --> DB
  DB --> RPC
  DB --> Audit
```

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Web (`apps/web`)** | React 19, TypeScript, Vite 6.4, Tailwind CSS v4, React Router 7, Lucide Icons |
| **Mobile (`apps/mobile`)** | React Native, Expo, TypeScript, EAS Updates (OTA) |
| **Shared (`packages/shared`)** | TypeScript domain types, role metadata, unit conversion (`g`/`ml`/`pcs`), date/expiry utilities |
| **Backend (`supabase`)** | PostgreSQL, Supabase Auth, Row Level Security, `SECURITY DEFINER` RPCs, SQL triggers |
| **Deployment** | Vercel (`vercel.json` at repo root + `apps/web/public/_headers`) |

---

## Monorepo Structure

```text
bakery-management-system/
├── apps/
│   ├── web/                    # React + Vite + Tailwind v4 web application
│   │   ├── public/             # _headers, favicon.svg, robots.txt
│   │   └── src/
│   │       ├── app/            # Lazy-loaded routes & role navigation
│   │       ├── components/     # AppLayout, Ledger, Motion, Skeleton, ErrorBoundary
│   │       ├── features/       # audit, auth, accounts, complaints, costing, dashboard,
│   │       │                   # delivery, display, margins, pantry, production, products,
│   │       │                   # purchases, quality, recipes, reports, sales, settings, suppliers
│   │       ├── hooks/          # useDebouncedValue
│   │       ├── lib/            # Supabase client (15s timeout wrapper)
│   │       └── styles/         # Warm-graphite & crust-amber design tokens + print CSS
│   └── mobile/                 # Expo React Native companion app
├── packages/shared/            # Shared TypeScript types, constants & utilities
├── supabase/seed/              # Initial schema & catalog seed SQL
├── docs/
│   ├── screenshots/            # Portfolio UI captures
│   ├── architecture/           # Workflows & permissions documentation
│   ├── data/                   # Recipe CSV template
│   └── Bakery_Manager_Complete_Changelog.pdf
├── vercel.json                 # Workspace build config, SPA rewrites & security headers
└── package.json                # npm workspaces root
```

---

## Local Setup

1. **Install dependencies** (monorepo root):
   ```bash
   npm install
   ```
2. **Database setup:** Create a Supabase project and run [`supabase/seed/bakery_database.sql`](supabase/seed/bakery_database.sql) in the SQL Editor (plus apply your RLS/audit schema migrations).
3. **Configure environment variables:** Copy `.env.example` to `apps/web/.env` and `apps/mobile/.env`, then set your **publishable** key (never place `service_role` keys in client apps):
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```
4. **Run the web app:**
   ```bash
   npm run dev:web
   ```
5. **Production build:**
   ```bash
   npm run build:web
   ```

---

## Deploying to Vercel

This repo includes a workspace-ready root [`vercel.json`](vercel.json) (`npm run build:web` → `apps/web/dist` with full security headers and SPA fallback rewrites).

1. Import **`Shashank7933/bakery-management-system`** at [vercel.com/new](https://vercel.com/new) (leave **Root Directory** as `.`).
2. Add Environment Variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Click **Deploy**.

### Pre-Launch Checklist (Real Bakery Production)
- [ ] Enable **Leaked Password Protection** in Supabase Dashboard → Auth → Password Security
- [ ] Enroll **MFA** for Owner and Main Admin accounts
- [ ] Remove temporary `@demo.bakery` demo accounts and seeded sample records before real transactions

---

## Credits

UI ledger redesign methodology adapted from [`unslop`](https://github.com/heydamir/unslop) by Damir Sokolovsky (`@heydamir`, CC BY 4.0).
