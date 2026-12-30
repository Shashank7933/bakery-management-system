import type {
  AppRouteKey,
  IngredientUnit,
  MovementReason,
  ProductCategory,
  UserRole,
} from '../types/database';

/** Active selectable roles across the bakery org chart (legacy 'manager' excluded). */
export const USER_ROLES: readonly UserRole[] = [
  'owner',
  'admin',
  'general_manager',
  'counter_manager',
  'kitchen_manager',
  'pantry_manager',
  'quality_manager',
  'accounts_manager',
  'delivery_manager',
  'staff',
] as const;

export type RoleGroup = 'executive' | 'department' | 'floor';

export interface RoleMeta {
  label: string;
  shortLabel: string;
  slug: string;
  group: RoleGroup;
  description: string;
  allowedRoutes: readonly AppRouteKey[];
}

export const ROLE_META: Record<UserRole, RoleMeta> = {
  owner: {
    label: 'Owner',
    shortLabel: 'Owner',
    slug: 'owner',
    group: 'executive',
    description: 'Clean executive oversight: P&L, shift sales, margins, delivery metrics, expenses, salaries, complaints, and team roles.',
    allowedRoutes: [
      'dashboard',
      'my_sales',
      'delivery_metrics',
      'margins',
      'reports',
      'expenses',
      'salaries',
      'complaints',
      'audit_log',
      'settings',
    ],
  },
  admin: {
    label: 'Main Admin',
    shortLabel: 'Admin',
    slug: 'admin',
    group: 'executive',
    description: 'System handling, team accounts, role assignments (except Owner), and full operations.',
    allowedRoutes: [
      'dashboard',
      'sales',
      'my_sales',
      'display',
      'deliveries',
      'delivery_customers',
      'delivery_metrics',
      'pantry',
      'products',
      'recipes',
      'recipe_approvals',
      'production',
      'bake_requests',
      'costing',
      'margins',
      'complaints',
      'suppliers',
      'purchases',
      'purchase_requests',
      'hygiene',
      'allergens',
      'compliance',
      'expenses',
      'salaries',
      'my_salary',
      'reports',
      'audit_log',
      'settings',
    ],
  },
  general_manager: {
    label: 'General Manager',
    shortLabel: 'GM',
    slug: 'general-manager',
    group: 'executive',
    description: 'Dashboard, pantry, products, margin reports, bake requests, recipe & purchase approvals, QA oversight, expenses, and complaints.',
    allowedRoutes: [
      'dashboard',
      'pantry',
      'products',
      'margins',
      'deliveries',
      'delivery_customers',
      'delivery_metrics',
      'bake_requests',
      'recipe_approvals',
      'purchase_requests',
      'hygiene',
      'allergens',
      'compliance',
      'expenses',
      'complaints',
    ],
  },
  counter_manager: {
    label: 'Counter Manager',
    shortLabel: 'Counter',
    slug: 'counter-manager',
    group: 'department',
    description: 'Runs counter sales, billing, display stock, own daily sales, logging expenses, and raising complaints.',
    allowedRoutes: ['dashboard', 'sales', 'my_sales', 'display', 'expenses', 'complaints'],
  },
  kitchen_manager: {
    label: 'Kitchen (Production) Manager',
    shortLabel: 'Kitchen',
    slug: 'kitchen-manager',
    group: 'department',
    description: 'Plans baking, handles GM-approved bake requests, proposes recipe edits (GM approval), logs expenses, and supervises bakers.',
    allowedRoutes: [
      'dashboard',
      'bake_requests',
      'production',
      'recipes',
      'recipe_approvals',
      'products',
      'pantry',
      'expenses',
      'complaints',
    ],
  },
  pantry_manager: {
    label: 'Pantry (Stores) Manager',
    shortLabel: 'Pantry',
    slug: 'pantry-manager',
    group: 'department',
    description: 'Looks after ingredient stock, purchase requests, expiry quarantine, stock counts, logging expenses, and complaints.',
    allowedRoutes: ['dashboard', 'pantry', 'purchases', 'purchase_requests', 'expenses', 'complaints'],
  },
  quality_manager: {
    label: 'Quality & Hygiene Manager',
    shortLabel: 'Quality',
    slug: 'quality-manager',
    group: 'department',
    description: 'Runs daily GMP/HACCP hygiene checks, temperature & CCP logs, batch QA inspections, allergen labels, FSSAI compliance, and expenses.',
    allowedRoutes: ['dashboard', 'hygiene', 'allergens', 'compliance', 'pantry', 'products', 'expenses', 'complaints'],
  },
  accounts_manager: {
    label: 'Accounts Manager',
    shortLabel: 'Accounts',
    slug: 'accounts-manager',
    group: 'department',
    description: 'Handles shift sales review, margins, expenses, salaries, supplier payables, P&L exports, and complaints.',
    allowedRoutes: ['dashboard', 'my_sales', 'margins', 'expenses', 'salaries', 'deliveries', 'delivery_customers', 'delivery_metrics', 'purchases', 'suppliers', 'reports', 'complaints'],
  },
  delivery_manager: {
    label: 'Delivery Manager',
    shortLabel: 'Delivery',
    slug: 'delivery-manager',
    group: 'department',
    description: 'Manages bulk & home delivery orders, B2B customers & standing orders, crates, packing sheets, metrics, COD handovers, ready stock, and delivery expenses.',
    allowedRoutes: ['dashboard', 'deliveries', 'delivery_customers', 'delivery_metrics', 'display', 'expenses', 'complaints'],
  },
  staff: {
    label: 'Worker / Staff',
    shortLabel: 'Staff',
    slug: 'staff',
    group: 'floor',
    description: 'Read-only floor view of GM-approved bake requests, recipes, pantry stock, production, personal salary status, and submitting complaints.',
    allowedRoutes: ['dashboard', 'bake_requests', 'pantry', 'recipes', 'production', 'my_salary', 'complaints'],
  },
  manager: {
    label: 'Counter Manager (Legacy)',
    shortLabel: 'Manager',
    slug: 'counter-manager',
    group: 'department',
    description: 'Legacy manager role — runs counter sales, display, and daily checks.',
    allowedRoutes: ['dashboard', 'products', 'recipes', 'production', 'pantry', 'reports'],
  },
};

export function getRoleBySlug(slug: string | undefined): UserRole | null {
  if (!slug) return null;
  const normalized = slug.toLowerCase();
  return USER_ROLES.find((r) => ROLE_META[r].slug === normalized) ?? null;
}

export function canAccessRoute(role: UserRole | null, route: AppRouteKey): boolean {
  if (!role) return false;
  return ROLE_META[role].allowedRoutes.includes(route);
}

export const canManageTeam = (role: UserRole | null) =>
  role === 'owner' || role === 'admin';

export const canManageComplaints = (role: UserRole | null) =>
  role === 'general_manager';

export const canViewAllComplaints = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'general_manager';

export const canRequestBake = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'counter_manager';

export const canApproveBake = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'general_manager';

export const canFulfillBake = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'kitchen_manager';

export const canSubmitRecipeChange = (role: UserRole | null) =>
  role === 'kitchen_manager' || role === 'owner' || role === 'admin';

export const canApproveRecipeChange = (role: UserRole | null) =>
  role === 'general_manager' || role === 'owner' || role === 'admin';

export const canRequestPurchase = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'pantry_manager';

export const canApprovePurchase = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'general_manager';

export const canQuarantineBatch = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager' ||
  role === 'quality_manager';

export const canManageQuality = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'quality_manager';

export const ALLERGEN_OPTIONS = [
  'Wheat / Gluten',
  'Milk / Dairy',
  'Eggs',
  'Tree Nuts',
  'Peanuts',
  'Soy',
  'Sesame',
] as const;

export const canManageCatalog = (role: UserRole | null) =>
  role === 'owner' || role === 'admin';

export const canManagePantry = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager';

export const canManageSuppliers = (role: UserRole | null) =>
  role === 'owner' || role === 'admin';

export const canManageAccounts = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'accounts_manager';

export const canManageProduction = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'kitchen_manager';

export const canManageSales = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'counter_manager';

export const canManageDeliveries = (role: UserRole | null) =>
  role === 'owner' || role === 'admin' || role === 'delivery_manager';

export const canViewDeliveries = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'delivery_manager' ||
  role === 'accounts_manager';

export const canViewSales = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'counter_manager' ||
  role === 'accounts_manager';

export const canLogStockEntry = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager' ||
  role === 'kitchen_manager' ||
  role === 'quality_manager';

export const INGREDIENT_UNITS: readonly IngredientUnit[] = ['g', 'ml', 'pcs'] as const;

export const PRODUCT_CATEGORIES: readonly ProductCategory[] = ['bread', 'biscuit'] as const;

export const MOVEMENT_REASONS: readonly MovementReason[] = [
  'purchase',
  'production',
  'waste',
  'correction',
] as const;

export const EXPIRY_WARNING_DAYS = 7;
