# Bakery Workflows & Permissions (Step 1)

Fill this out before building the web app screens so the software matches daily bakery operations.

## 1. Receiving Stock (Purchases)
- Who receives deliveries?
- Are expiry dates printed on every batch? What if an item has no expiry date?
- Purchase unit vs usage unit examples (e.g., buy Maida in 50 kg bags → store/use in `g`).

## 2. Daily Baking & Production
- Who records baked batches, and when (before baking, after baking, or end of day)?
- Are batches always fixed size (e.g., 1 batch = 40 loaves), or partial/half batches?

## 3. Wastage & Stock Corrections
- What counts as waste (expired stock, burnt batch, spilled ingredient, damaged pack)?
- Who is allowed to do a physical stock count correction (`correction`)?

## 4. Roles & Permissions
Current database rules (`supabase/seed/bakery_database.sql`):
- **Owner (`owner`):** Full read/write across products, recipes, suppliers, ingredients, batches, movements, and users.
- **Staff (`staff`):** Can view all tables, add incoming batches, and log `'purchase'` or `'waste'` movements (plus call `record_production`).

## 5. Open Decisions
- Phones used by team: Android / iPhone / both?
- Customer billing (GST) needed later, or pantry & products only?
- Merge `Wheat flour` and `Whole wheat flour`?
- Define: `Spices (specify)`, `Raising agents (specify)`, `Flavouring agents (specify)`.
- Confirm defaults: Banana Bread (`Butter` vs oil), Khari (`Butter` vs margarine), Macaroons (`Eggs` vs condensed milk).
- Check liquids for Multigrain Bread, Garlic Bread, and Seed Bread.
