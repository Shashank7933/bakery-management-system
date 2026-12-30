import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  Calculator,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Croissant,
  FileCheck2,
  Flame,
  Gauge,
  LayoutDashboard,
  LogOut,
  MessageSquareWarning,
  Package,
  PackageCheck,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { canAccessRoute, ROLE_META, type AppRouteKey, type UserRole } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';

interface NavItem {
  key: AppRouteKey;
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'top' | 'sales' | 'kitchen' | 'finance' | 'quality';
}

const navItems: NavItem[] = [
  { key: 'dashboard', to: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'top' },
  { key: 'sales', to: '/sales', label: 'Counter Sales', icon: Receipt, group: 'sales' },
  { key: 'my_sales', to: '/my-sales', label: 'My Sales', icon: UserCheck, group: 'sales' },
  { key: 'display', to: '/display-stock', label: 'Display Stock', icon: Store, group: 'sales' },
  { key: 'deliveries', to: '/deliveries', label: 'Orders & Dispatch', icon: PackageCheck, group: 'sales' },
  { key: 'delivery_customers', to: '/delivery-customers', label: 'B2B Customers', icon: Building2, group: 'sales' },
  { key: 'delivery_metrics', to: '/delivery-metrics', label: 'Delivery Metrics', icon: Gauge, group: 'sales' },
  { key: 'pantry', to: '/pantry', label: 'Pantry', icon: Package, group: 'kitchen' },
  { key: 'products', to: '/products', label: 'Products', icon: Croissant, group: 'kitchen' },
  { key: 'recipes', to: '/recipes', label: 'Recipes', icon: BookOpen, group: 'kitchen' },
  { key: 'recipe_approvals', to: '/recipe-approvals', label: 'Recipe Approvals', icon: ClipboardCheck, group: 'kitchen' },
  { key: 'production', to: '/production', label: 'Production', icon: Flame, group: 'kitchen' },
  { key: 'bake_requests', to: '/bake-requests', label: 'Bake Requests', icon: Bell, group: 'kitchen' },
  { key: 'costing', to: '/costing', label: 'Costing', icon: Calculator, group: 'finance' },
  { key: 'margins', to: '/margins', label: 'Margin Reports', icon: TrendingUp, group: 'finance' },
  { key: 'expenses', to: '/expenses', label: 'Expenses', icon: Wallet, group: 'finance' },
  { key: 'salaries', to: '/salaries', label: 'Salaries', icon: Users, group: 'finance' },
  { key: 'my_salary', to: '/my-salary', label: 'My Salary', icon: Wallet, group: 'finance' },
  { key: 'suppliers', to: '/suppliers', label: 'Suppliers', icon: Truck, group: 'finance' },
  { key: 'purchases', to: '/purchases', label: 'Purchases', icon: ShoppingBag, group: 'finance' },
  { key: 'purchase_requests', to: '/purchase-requests', label: 'Purchase Requests', icon: ClipboardList, group: 'finance' },
  { key: 'reports', to: '/reports', label: 'Reports', icon: BarChart3, group: 'finance' },
  { key: 'hygiene', to: '/hygiene', label: 'Hygiene & HACCP', icon: ShieldCheck, group: 'quality' },
  { key: 'allergens', to: '/allergens', label: 'Allergens & Labels', icon: Tag, group: 'quality' },
  { key: 'compliance', to: '/compliance', label: 'FSSAI Compliance', icon: FileCheck2, group: 'quality' },
  { key: 'complaints', to: '/complaints', label: 'Complaints', icon: MessageSquareWarning, group: 'quality' },
  { key: 'settings', to: '/settings', label: 'Settings', icon: Settings, group: 'quality' },
];

const NAV_GROUPS: { id: 'sales' | 'kitchen' | 'finance' | 'quality'; label: string }[] = [
  { id: 'sales', label: 'Sales & Delivery' },
  { id: 'kitchen', label: 'Kitchen & Pantry' },
  { id: 'finance', label: 'Finance & Supply' },
  { id: 'quality', label: 'Quality & Admin' },
];

const roleBadgeStyles: Record<UserRole, string> = {
  owner: 'bg-amber-100 text-amber-900',
  admin: 'bg-slate-200 text-slate-900',
  general_manager: 'bg-indigo-100 text-indigo-900',
  counter_manager: 'bg-sky-100 text-sky-900',
  kitchen_manager: 'bg-orange-100 text-orange-900',
  pantry_manager: 'bg-bakery-100 text-bakery-900',
  quality_manager: 'bg-teal-100 text-teal-900',
  accounts_manager: 'bg-emerald-100 text-emerald-900',
  delivery_manager: 'bg-violet-100 text-violet-900',
  staff: 'bg-lime-100 text-lime-900',
  manager: 'bg-sky-100 text-sky-900',
};

export function AppLayout() {
  const { profile, user, role, signOut } = useAuth();
  const location = useLocation();
  const visibleItems = navItems.filter((item) => canAccessRoute(role, item.key));
  const useGroupedNav = visibleItems.length > 14;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    sales: true,
    kitchen: false,
    finance: false,
    quality: false,
  });

  function renderNavLink({ key, to, label, icon: Icon }: NavItem) {
    const displayLabel =
      key === 'my_sales' && (role === 'owner' || role === 'admin' || role === 'accounts_manager')
        ? 'Sales Monitor'
        : key === 'expenses' && !(role === 'owner' || role === 'admin' || role === 'accounts_manager')
          ? 'Log Expense'
          : label;
    return (
      <NavLink
        key={to}
        to={to}
        end={to === '/'}
        className={({ isActive }) =>
          `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
            isActive
              ? 'bg-bakery-100 text-bakery-900'
              : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
          }`
        }
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="truncate">{displayLabel}</span>
      </NavLink>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex bg-stone-50 text-stone-900 print:h-auto print:overflow-visible print:block print:bg-white">
      <aside className="w-60 h-full shrink-0 border-r border-stone-200 bg-white flex flex-col print:hidden">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-stone-200">
          <div className="w-8 h-8 rounded-lg bg-bakery-600 text-white flex items-center justify-center">
            <Croissant className="w-5 h-5" />
          </div>
          <div>
            <p className="font-semibold text-sm leading-tight text-stone-900">Bakery Manager</p>
            <p className="text-xs text-stone-500">Product &amp; Pantry</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {!useGroupedNav ? (
            visibleItems.map(renderNavLink)
          ) : (
            <>
              {visibleItems.filter((item) => item.group === 'top').map(renderNavLink)}
              <div className="pt-2 space-y-1">
                {NAV_GROUPS.map((grp) => {
                  const groupItems = visibleItems.filter((item) => item.group === grp.id);
                  if (groupItems.length === 0) return null;
                  const hasActive = groupItems.some((item) => location.pathname === item.to);
                  const isOpen = hasActive || Boolean(openGroups[grp.id]);
                  return (
                    <div key={grp.id} className="pt-1">
                      <button
                        type="button"
                        onClick={() => setOpenGroups((prev) => ({ ...prev, [grp.id]: !isOpen }))}
                        className="w-full flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400 hover:text-stone-700 transition-colors"
                      >
                        <span>{grp.label}</span>
                        {isOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {isOpen && <div className="space-y-0.5 mt-0.5">{groupItems.map(renderNavLink)}</div>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </nav>

        <div className="p-3 border-t border-stone-200 space-y-3">
          <div className="px-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-stone-900 truncate">
                {profile?.full_name || user?.email || 'Signed in'}
              </p>
              {role && (
                <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium ${roleBadgeStyles[role]}`}>
                  {ROLE_META[role].shortLabel}
                </span>
              )}
            </div>
            {profile?.full_name && user?.email && (
              <p className="text-[11px] text-stone-500 truncate mt-0.5">{user.email}</p>
            )}
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium py-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
        <main className="flex-1 overflow-y-auto min-h-0">
          <div className="p-6 max-w-6xl w-full h-full mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
