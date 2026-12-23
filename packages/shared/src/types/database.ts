export type UserRole =
  | 'owner'
  | 'admin'
  | 'general_manager'
  | 'counter_manager'
  | 'kitchen_manager'
  | 'pantry_manager'
  | 'quality_manager'
  | 'accounts_manager'
  | 'delivery_manager'
  | 'staff'
  | 'manager'; // legacy alias kept for DB enum compatibility

export type AppRouteKey =
  | 'dashboard'
  | 'sales'
  | 'pantry'
  | 'products'
  | 'recipes'
  | 'production'
  | 'costing'
  | 'suppliers'
  | 'purchases'
  | 'reports'
  | 'settings';

export type PaymentMethod = 'cash' | 'upi' | 'card';

export type IngredientUnit = 'g' | 'ml' | 'pcs';

export type ProductCategory = 'bread' | 'biscuit';

export type MovementReason = 'purchase' | 'production' | 'waste' | 'correction';

export interface Profile {
  id: string;
  full_name: string | null;
  role: UserRole;
}

export interface Ingredient {
  id: number;
  name: string;
  unit: IngredientUnit;
  low_stock_level: number;
  track_stock: boolean;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string | null;
}

export interface Batch {
  id: number;
  ingredient_id: number;
  supplier_id: number | null;
  received_on: string;
  expires_on: string | null;
  cost_per_unit: number | null;
}

export interface Product {
  id: number;
  name: string;
  category: ProductCategory;
  yield_pieces: number | null;
  selling_price: number | null;
}

export interface RecipeItem {
  product_id: number;
  ingredient_id: number;
  quantity: number | null;
  note: string | null;
}

export interface ProductionEntry {
  id: number;
  product_id: number;
  batches_made: number;
  made_at: string;
  made_by: string | null;
}

export interface StockMovement {
  id: number;
  batch_id: number;
  quantity: number;
  reason: MovementReason;
  production_id: number | null;
  created_at: string;
  created_by: string | null;
}

export interface BatchStockRow {
  batch_id: number;
  ingredient_id: number;
  expires_on: string | null;
  quantity: number;
}

export interface PantryRow {
  id: number;
  name: string;
  unit: IngredientUnit;
  in_stock: number;
  is_low: boolean;
  next_expiry: string | null;
}

export interface FinishedStockRow {
  product_id: number;
  name: string;
  category: ProductCategory;
  selling_price: number | null;
  yield_pieces: number | null;
  produced_pieces: number;
  sold_pieces: number;
  on_display: number;
}

export interface Sale {
  id: number;
  customer_name: string | null;
  customer_phone: string | null;
  payment_method: PaymentMethod;
  subtotal: number;
  discount: number;
  total_amount: number;
  sold_at: string;
  sold_by: string | null;
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id: number;
  quantity: number;
  unit_price: number;
  line_total: number;
}
