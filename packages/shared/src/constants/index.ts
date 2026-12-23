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
    description: 'Full control of the bakery, master recipes, prices, admins, and team roles.',
    allowedRoutes: [
      'dashboard',
      'sales',
      'pantry',
      'products',
      'recipes',
      'production',
      'costing',
      'suppliers',
      'purchases',
      'reports',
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
      'pantry',
      'products',
      'recipes',
      'production',
      'costing',
      'suppliers',
      'purchases',
      'reports',
      'settings',
    ],
  },
  general_manager: {
    label: 'General Manager',
    shortLabel: 'GM',
    slug: 'general-manager',
    group: 'executive',
    description: 'Oversees all department managers across pantry, kitchen, sales, quality, accounts, and delivery.',
    allowedRoutes: [
      'dashboard',
      'sales',
      'pantry',
      'products',
      'recipes',
      'production',
      'costing',
      'suppliers',
      'purchases',
      'reports',
    ],
  },
  counter_manager: {
    label: 'Counter Manager',
    shortLabel: 'Counter',
    slug: 'counter-manager',
    group: 'department',
    description: 'Runs sales, billing, the display, and customer service.',
    allowedRoutes: ['dashboard', 'sales', 'products', 'recipes', 'production', 'pantry', 'reports'],
  },
  kitchen_manager: {
    label: 'Kitchen (Production) Manager',
    shortLabel: 'Kitchen',
    slug: 'kitchen-manager',
    group: 'department',
    description: 'Plans baking and supervises bakers and pastry chefs.',
    allowedRoutes: ['dashboard', 'production', 'recipes', 'products', 'pantry'],
  },
  pantry_manager: {
    label: 'Pantry (Stores) Manager',
    shortLabel: 'Pantry',
    slug: 'pantry-manager',
    group: 'department',
    description: 'Looks after ingredient stock, orders supplies, and checks expiry dates.',
    allowedRoutes: ['dashboard', 'pantry', 'suppliers', 'purchases', 'products', 'recipes'],
  },
  quality_manager: {
    label: 'Quality & Hygiene Manager',
    shortLabel: 'Quality',
    slug: 'quality-manager',
    group: 'department',
    description: 'Checks food safety, cleanliness, expiry control, waste, and allergen labels.',
    allowedRoutes: ['dashboard', 'pantry', 'products', 'recipes', 'production', 'reports'],
  },
  accounts_manager: {
    label: 'Accounts Manager',
    shortLabel: 'Accounts',
    slug: 'accounts-manager',
    group: 'department',
    description: 'Handles cash, expenses, salaries, margins, and sales records.',
    allowedRoutes: ['dashboard', 'sales', 'costing', 'purchases', 'suppliers', 'reports'],
  },
  delivery_manager: {
    label: 'Delivery Manager',
    shortLabel: 'Delivery',
    slug: 'delivery-manager',
    group: 'department',
    description: 'Organises bulk orders, packing, and deliveries.',
    allowedRoutes: ['dashboard', 'sales', 'products', 'production', 'reports'],
  },
  staff: {
    label: 'Worker / Staff',
    shortLabel: 'Staff',
    slug: 'staff',
    group: 'floor',
    description: 'Daily baking floor work: view stock/recipes, log incoming stock, waste, and baked batches.',
    allowedRoutes: ['dashboard', 'pantry', 'products', 'recipes', 'production'],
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

export const canManageCatalog = (role: UserRole | null) =>
  role === 'owner' || role === 'admin';

export const canManagePantry = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager';

export const canManageSuppliers = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager' ||
  role === 'accounts_manager';

export const canManageProduction = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'kitchen_manager' ||
  role === 'staff';

export const canManageSales = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'counter_manager';

export const canViewSales = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'counter_manager' ||
  role === 'accounts_manager' ||
  role === 'delivery_manager';

export const canLogStockEntry = (role: UserRole | null) =>
  role === 'owner' ||
  role === 'admin' ||
  role === 'general_manager' ||
  role === 'pantry_manager' ||
  role === 'kitchen_manager' ||
  role === 'quality_manager' ||
  role === 'staff';

export const INGREDIENT_UNITS: readonly IngredientUnit[] = ['g', 'ml', 'pcs'] as const;

export const PRODUCT_CATEGORIES: readonly ProductCategory[] = ['bread', 'biscuit'] as const;

export const MOVEMENT_REASONS: readonly MovementReason[] = [
  'purchase',
  'production',
  'waste',
  'correction',
] as const;

export const EXPIRY_WARNING_DAYS = 7;
