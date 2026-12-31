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
  | 'my_sales'
  | 'display'
  | 'deliveries'
  | 'delivery_customers'
  | 'delivery_metrics'
  | 'pantry'
  | 'products'
  | 'recipes'
  | 'recipe_approvals'
  | 'production'
  | 'bake_requests'
  | 'costing'
  | 'margins'
  | 'complaints'
  | 'suppliers'
  | 'purchases'
  | 'purchase_requests'
  | 'hygiene'
  | 'allergens'
  | 'compliance'
  | 'expenses'
  | 'salaries'
  | 'my_salary'
  | 'reports'
  | 'audit_log'
  | 'settings';

export type PaymentMethod = 'cash' | 'upi' | 'card';

export type SaleStatus = 'completed' | 'voided';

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
  is_quarantined?: boolean;
  quarantine_reason?: string | null;
  quarantined_at?: string | null;
  quarantined_by?: string | null;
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
  note?: string | null;
  production_id: number | null;
  created_at: string;
  created_by: string | null;
}

export interface BatchStockRow {
  batch_id: number;
  ingredient_id: number;
  expires_on: string | null;
  quantity: number;
  is_quarantined?: boolean;
  quarantine_reason?: string | null;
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
  discount_reason?: string | null;
  total_amount: number;
  amount_received?: number | null;
  change_given?: number;
  status?: SaleStatus;
  void_reason?: string | null;
  voided_at?: string | null;
  voided_by?: string | null;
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

export type ComplaintCategory =
  | 'stock'
  | 'equipment'
  | 'quality'
  | 'hygiene'
  | 'counter'
  | 'delivery'
  | 'staff'
  | 'other';

export type ComplaintPriority = 'low' | 'normal' | 'high' | 'urgent';

export type ComplaintStatus = 'open' | 'in_progress' | 'resolved' | 'dismissed';

export interface Complaint {
  id: number;
  title: string;
  description: string;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  submitted_by: string;
  submitted_by_name: string | null;
  submitted_by_role: string | null;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type BakeRequestStatus =
  | 'pending_gm'
  | 'approved'
  | 'rejected'
  | 'baking'
  | 'done'
  | 'cancelled';

export type RecipeChangeStatus = 'pending_gm' | 'approved' | 'rejected' | 'cancelled';

export interface RecipeChangeItemSnapshot {
  ingredient_id: number;
  name: string;
  unit: IngredientUnit;
  quantity: number | null;
  note: string | null;
}

export interface RecipeChangeRequest {
  id: number;
  product_id: number;
  product_name: string;
  current_yield: number | null;
  proposed_yield: number | null;
  current_items: RecipeChangeItemSnapshot[];
  proposed_items: RecipeChangeItemSnapshot[];
  reason: string | null;
  status: RecipeChangeStatus;
  requested_by: string;
  requested_by_name: string | null;
  gm_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface BakeRequest {
  id: number;
  product_id: number;
  quantity_requested: number;
  note: string | null;
  gm_note: string | null;
  status: BakeRequestStatus;
  requested_by: string;
  requested_by_name: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  completed_at: string | null;
  completed_by: string | null;
}

export type PurchaseRequestUrgency = 'low' | 'normal' | 'high' | 'urgent';

export type PurchaseRequestStatus =
  | 'pending_gm'
  | 'approved'
  | 'rejected'
  | 'received'
  | 'cancelled';

export interface PurchaseRequest {
  id: number;
  ingredient_id: number;
  supplier_id: number | null;
  quantity: number;
  estimated_cost: number | null;
  urgency: PurchaseRequestUrgency;
  note: string | null;
  status: PurchaseRequestStatus;
  requested_by: string;
  requested_by_name: string | null;
  gm_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
  received_batch_id: number | null;
  received_at: string | null;
  received_by: string | null;
  created_at: string;
}

export interface BakeQueueShortageRow {
  ingredient_id: number;
  ingredient_name: string;
  unit: IngredientUnit;
  needed_qty: number;
  usable_stock: number;
  shortage_qty: number;
  queue_requests_count: number;
}

export type HygieneShift = 'morning' | 'midday' | 'closing';
export type HygieneStatus = 'pass' | 'fail' | 'na';

export interface HygieneCheck {
  id: number;
  check_date: string;
  shift: HygieneShift;
  zone: string;
  checkpoint: string;
  standard_text: string | null;
  status: HygieneStatus;
  corrective_action: string | null;
  checked_by: string;
  checked_by_name: string | null;
  created_at: string;
}

export type EquipmentType =
  | 'chiller'
  | 'freezer'
  | 'oven_core'
  | 'cooling_room'
  | 'metal_detector'
  | 'calibration';

export interface TemperatureLog {
  id: number;
  zone_name: string;
  equipment_type: EquipmentType;
  reading_value: number;
  unit: string;
  min_limit: number | null;
  max_limit: number | null;
  is_pass: boolean;
  corrective_action: string | null;
  logged_by: string;
  logged_by_name: string | null;
  logged_at: string;
}

export type BatchInspectionStatus = 'pass' | 'hold' | 'fail';

export interface BatchInspection {
  id: number;
  batch_id: number;
  status: BatchInspectionStatus;
  pest_free: boolean;
  pack_intact: boolean;
  temp_ok: boolean;
  label_ok: boolean;
  checks_note: string | null;
  corrective_action: string | null;
  inspected_by: string;
  inspected_by_name: string | null;
  inspected_at: string;
}

export interface ProductAllergen {
  product_id: number;
  allergens: string[];
  best_before_days: number | null;
  storage_note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export type ComplianceCategory =
  | 'fssai'
  | 'water_test'
  | 'pest_control'
  | 'medical_fitness'
  | 'calibration_cert'
  | 'other';

export interface ComplianceRecord {
  id: number;
  title: string;
  category: ComplianceCategory;
  reference_no: string | null;
  issued_on: string | null;
  expires_on: string | null;
  notes: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  updated_at: string;
}

export type ExpenseCategory =
  | 'rent'
  | 'electricity'
  | 'gas'
  | 'packaging'
  | 'transport'
  | 'repairs'
  | 'marketing'
  | 'misc';

export type FinancePaymentMethod = 'cash' | 'upi' | 'card' | 'bank';

export type ExpenseApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ExpenseRecord {
  id: number;
  expense_date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  payment_method: FinancePaymentMethod;
  vendor_name: string | null;
  reference_no: string | null;
  notes: string | null;
  approval_status: ExpenseApprovalStatus;
  submitted_by_role: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  logged_by: string;
  logged_by_name: string | null;
  created_at: string;
}

export type SalaryStatus = 'pending' | 'partial' | 'paid';

export interface SalaryRecord {
  id: number;
  profile_id: string;
  staff_name: string;
  pay_month: string;
  base_salary: number;
  advances_paid: number;
  bonus: number;
  deductions: number;
  status: SalaryStatus;
  paid_on: string | null;
  payment_method: 'cash' | 'upi' | 'bank';
  notes: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  updated_at: string;
}

export interface SupplierPayment {
  id: number;
  supplier_id: number;
  payment_date: string;
  amount: number;
  payment_method: 'cash' | 'upi' | 'bank' | 'cheque';
  reference_no: string | null;
  notes: string | null;
  recorded_by: string;
  recorded_by_name: string | null;
  created_at: string;
}

export interface CashClosing {
  id: number;
  closing_date: string;
  opening_cash: number;
  expected_cash: number;
  counted_cash: number;
  difference: number;
  cash_sales: number;
  upi_sales: number;
  card_sales: number;
  voided_count: number;
  voided_total: number;
  bills_count: number;
  notes: string | null;
  closed_at: string;
  closed_by: string | null;
}

export type DeliveryOrderType = 'wholesale' | 'home';
export type DeliverySlot = 'morning' | 'afternoon' | 'evening';
export type DeliveryPaymentMode = 'cod' | 'upi' | 'paid' | 'credit';
export type DeliveryStatus =
  | 'pending'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'cancelled';

export interface DeliveryOrderItem {
  product_id: number;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface DeliveryOrder {
  id: number;
  order_no: string | null;
  customer_name: string;
  customer_phone: string | null;
  delivery_address: string;
  order_type: DeliveryOrderType;
  delivery_date: string;
  delivery_slot: DeliverySlot;
  items: DeliveryOrderItem[];
  total_amount: number;
  payment_mode: DeliveryPaymentMode;
  status: DeliveryStatus;
  route_area: string | null;
  customer_id: number | null;
  driver_name: string | null;
  vehicle_note: string | null;
  notes: string | null;
  crates_out: number;
  crates_returned: number;
  damaged_pieces: number;
  receiver_name: string | null;
  cod_collected_amount: number;
  cod_handed_over: boolean;
  cod_handed_over_at: string | null;
  cod_handed_over_by: string | null;
  cod_handed_over_by_name: string | null;
  cod_handover_note: string | null;
  created_by: string;
  created_by_name: string | null;
  packed_at: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  failure_reason: string | null;
  updated_at: string;
  created_at: string;
}

export interface DeliveryCustomer {
  id: number;
  name: string;
  phone: string | null;
  address: string;
  route_area: string | null;
  customer_type: DeliveryOrderType;
  default_slot: DeliverySlot;
  default_payment_mode: DeliveryPaymentMode;
  credit_limit: number;
  standing_active: boolean;
  standing_items: DeliveryOrderItem[];
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}
