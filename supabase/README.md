# Supabase Database Folder

## Files
- `seed/bakery_database.sql` — Initial schema, RLS policies, FEFO `record_production()` function, and seeded catalog (66 ingredients, 70 products, recipe ingredient links without quantities yet).
- `migrations/` — Future schema changes. Once Supabase CLI is linked, create migrations with `supabase migration new <name>` instead of inventing filenames.
- `functions/` — Future Edge Functions (e.g., scheduled low-stock and expiry notifications).
- `tests/` — SQL and RLS verification scripts.

## Setup Notes
1. Create a Supabase project.
2. Paste and run `seed/bakery_database.sql` in the SQL Editor (or apply via Supabase CLI).
3. Views (`batch_stock`, `pantry`) use `security_invoker = true` so RLS is respected.
4. Client apps (`apps/web`, `apps/mobile`) must use only the **publishable** (anon) key — never the `service_role` or secret key.
5. After adding users in Supabase Auth, insert matching rows into `profiles` with role `'owner'` or `'staff'`.
