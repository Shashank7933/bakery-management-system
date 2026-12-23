# Bakery Management Project

Full-fledged product and pantry management system for a bakery: a **laptop web app** for full management and a lightweight **mobile app** for stock checking, alerts, and quick entries — both synced in real time through **Supabase**.

## Tech Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Laptop web app (`apps/web`) | React + TypeScript + Vite + Tailwind CSS | Full editing: pantry, batches, expiry, products, recipes, costing, suppliers, purchases, reports, users |
| Mobile app (`apps/mobile`) | React Native + Expo + TypeScript | Lightweight: view stock & expiry, push alerts, quick stock entry, view-only catalog & basic summary |
| Shared code (`packages/shared`) | TypeScript | Database types, unit conversion (`g`/`ml`/`pcs`), validation schemas, constants, shared API queries |
| Backend & DB (`supabase`) | Supabase (PostgreSQL + Auth + RLS) | Shared database, row-level security (`owner` vs `staff`), FEFO production deduction, real-time sync |

## Folder Structure

```text
bakery management project/
├── apps/
│   ├── web/                       # Laptop web app (React + TypeScript + Tailwind CSS)
│   │   ├── public/                # Static assets & icons
│   │   └── src/
│   │       ├── app/               # Router, providers, root App
│   │       ├── components/
│   │       │   ├── ui/            # Reusable buttons, inputs, modals, tables, badges
│   │       │   └── layout/        # Sidebar, header, page shells
│   │       ├── features/          # Feature-based modules
│   │       │   ├── auth/          # Login & session handling
│   │       │   ├── dashboard/     # Daily overview, low-stock & expiry summary
│   │       │   ├── pantry/        # Ingredients, batches, stock in/out, expiry, waste
│   │       │   ├── products/      # 70 products (breads & biscuits/cookies)
│   │       │   ├── recipes/       # Recipe ingredients & batch quantities
│   │       │   ├── production/    # Record baking batches (calls record_production)
│   │       │   ├── costing/       # Ingredient cost & product margin calculator
│   │       │   ├── suppliers/     # Supplier directory & contacts
│   │       │   ├── purchases/     # Purchase entries & reorder lists
│   │       │   ├── reports/       # Daily production, usage & wastage reports
│   │       │   └── settings/      # Users, roles (owner/staff) & bakery settings
│   │       ├── lib/               # Supabase client & app config
│   │       ├── styles/            # Global & Tailwind CSS files
│   │       └── types/             # Web-only types
│   │
│   └── mobile/                    # Lightweight mobile app (React Native + Expo)
│       ├── assets/                # App icon, splash screen, images
│       └── src/
│           ├── app/               # Navigation & screens entry
│           ├── components/ui/     # Mobile UI primitives
│           ├── features/
│           │   ├── auth/          # Sign-in screen
│           │   ├── stock/         # View current stock & batch expiry dates
│           │   ├── alerts/        # Low-stock & near-expiry alerts
│           │   ├── quick-entry/   # Fast stock in / waste entry
│           │   ├── catalog/       # View-only products, recipes & suppliers
│           │   └── summary/       # Basic daily summary
│           ├── hooks/             # Mobile hooks
│           ├── lib/               # Supabase client & offline/secure storage
│           └── notifications/     # Push notification setup & handlers
│
├── packages/
│   └── shared/                    # Shared between web & mobile (@bakery/shared)
│       └── src/
│           ├── api/               # Shared Supabase query helpers
│           ├── constants/         # Units, reasons, roles, alert thresholds
│           ├── schemas/           # Validation schemas (forms & API payloads)
│           ├── types/             # Generated Supabase DB & domain types
│           └── utils/             # Unit conversions (kg↔g, L↔ml), date/expiry helpers
│
├── supabase/                      # Database, auth policies & backend logic
│   ├── migrations/                # Versioned SQL migrations (via `supabase migration new`)
│   ├── seed/
│   │   └── bakery_database.sql    # Initial schema, RLS, FEFO function & 70-product seed
│   ├── functions/                 # Edge Functions (e.g., low-stock/expiry alerts)
│   └── tests/                     # SQL & RLS verification scripts
│
├── docs/                          # Planning, data & imported context
│   ├── architecture/
│   │   └── workflows.md           # Bakery workflows & permissions checklist
│   ├── data/
│   │   └── recipes-template.csv   # Spreadsheet template to fill recipe quantities
│   ├── wireframes/                # Screen sketches for laptop & mobile
│   └── imported/
│       ├── PROJECT_CONTEXT.md     # Distilled decisions & open questions
│       └── imported_chat_transcript.md  # Full imported Claude.ai conversation
│
├── scripts/                       # Helper scripts (CSV->SQL recipe loader, backups, etc.)
├── .env.example                   # Environment variable template (never commit real .env)
├── .gitignore
├── package.json                   # Monorepo workspace root
└── README.md
```

## Getting Started

1. **Database setup:** Open your Supabase project → SQL Editor → run [`supabase/seed/bakery_database.sql`](supabase/seed/bakery_database.sql).
2. **Environment variables:** Copy `.env.example` to `.env` inside `apps/web/` and `apps/mobile/` and fill in your Supabase URL and **publishable** key (never use `service_role` in client apps).
3. **Fill recipe quantities:** Open [`docs/data/recipes-template.csv`](docs/data/recipes-template.csv) in Excel or Google Sheets to enter `yield_pieces` and ingredient `quantity` values (`g`, `ml`, `pcs`).
4. **Build v1 first (steps 1–7):** Confirm bakery workflows, scaffold `apps/web` (Vite + React + Tailwind), connect Supabase Auth + RLS, and ship the pantry module before adding recipes, costing, purchases, and `apps/mobile`.

See [`docs/imported/PROJECT_CONTEXT.md`](docs/imported/PROJECT_CONTEXT.md) for the full 12-step roadmap and open questions.
