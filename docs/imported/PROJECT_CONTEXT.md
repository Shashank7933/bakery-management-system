# Bakery Product & Pantry Management App — Project Context

Imported from Claude.ai chat: **Bakery product and pantry management app**
- Source URL: https://claude.ai/chat/301bbf3f-dff8-3a3c-a8cc-2b139d7b07d2
- Imported: 2026-12-22
- Database schema & seed file: [`bakery_database.sql`](bakery_database.sql)
- Full chat transcript: [`imported_chat_transcript.md`](imported_chat_transcript.md)

## Agreed Approach & Architecture

The bakery primarily manages operations from a **laptop**, with **phones** used mostly for checking stock/alerts and occasional quick entries. Chosen approach: **hybrid web + light mobile app sharing one Supabase backend**.

| Platform | Tech Stack | Scope |
| --- | --- | --- |
| Laptop (web app) | React + TypeScript (+ Tailwind CSS) | Full management: dashboard, pantry, batches, expiry, products, recipes, costing, suppliers, purchases, reports, user roles |
| Mobile app | React Native + Expo (lightweight) | View stock & expiry dates, low-stock/expiry push alerts, simple quick stock entry; view-only for products/recipes/costing/suppliers/purchases; basic summary |
| Backend / DB / Auth | Supabase (PostgreSQL + Auth + RLS) | Shared database, real-time cross-device sync, row-level security (`owner` vs `staff`) |

## Build Order (12-Step Roadmap)

1. Document bakery workflows (receiving stock, usage, baking, waste, permissions).
2. Collect data (ingredients, units, current stock, expiry dates, suppliers, products, recipes).
3. Sketch screens (laptop & mobile).
4. Set up project (Node.js, Git, Supabase project).
5. Design database *(initial schema & seed ready in `bakery_database.sql`)*.
6. Add logins & permissions (RLS policies included in `bakery_database.sql`).
7. Build laptop web app pantry section (**v1 milestone: steps 1–7**).
8. Add products, recipes, automatic deduction (`record_production`), and costing.
9. Add suppliers, purchases, reorder lists, and reports.
10. Build lightweight mobile app (React Native + Expo) with notifications.
11. Test alongside real bakery operations for 1–2 weeks vs physical counts.
12. Host web app, deploy mobile app, set up backups, and train staff.

## Current Database (`bakery_database.sql`)

- **8 tables:** `profiles`, `ingredients`, `suppliers`, `batches`, `products`, `recipe_items`, `production`, `stock_movements`
- **2 views:** `batch_stock`, `pantry`
- **3 functions:** `record_production(p_product, p_batches)` (FEFO deduction, skips expired stock), `is_member()`, `is_owner()`
- **RLS:** All 8 tables protected; signed-in members can read, owners can edit everything, staff can insert batches and `'purchase'`/`'waste'` stock movements.
- **Seeded data:**
  - **66 ingredients** (`g`, `ml`, `pcs`; `Water` has `track_stock = false`)
  - **70 products** (**30 breads**, **40 biscuits/cookies**)
  - **Recipe links** populated without quantities yet (`quantity` is `NULL`).

## Open Questions (Where We Left Off)

1. **Recipe quantities & batch yields:** Send quantities and pieces per batch for a sample product first (e.g., *White Bread*: maida 10 kg, yeast 150 g, makes 40 loaves) to confirm the format before filling all 70.
2. **Phones used by team:** Android, iPhone, or both? (Affects mobile distribution.)
3. **Billing / GST:** Needed later, or pantry & product management only?
4. **Ingredient clarifications in `bakery_database.sql`:**
   - Merge `Wheat flour` and `Whole wheat flour` if they are the same item in store?
   - Clarify vague entries: `Spices (specify)`, `Raising agents (specify)`, `Flavouring agents (specify)`.
   - Pick defaults for alternatives: Banana Bread (`Butter` vs oil), Khari Biscuits (`Butter` vs margarine), Macaroons (`Eggs` egg whites vs condensed milk).
   - Check liquids possibly missing from Multigrain Bread, Garlic Bread, and Seed Bread.
