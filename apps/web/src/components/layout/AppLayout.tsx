import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Calculator,
  Croissant,
  Flame,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { canAccessRoute, ROLE_META, type AppRouteKey, type UserRole } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';

interface NavItem {
  key: AppRouteKey;
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
}

const navItems: NavItem[] = [
  { key: 'dashboard', to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'sales', to: '/sales', label: 'Counter Sales', icon: Receipt },
  { key: 'pantry', to: '/pantry', label: 'Pantry', icon: Package },
  { key: 'products', to: '/products', label: 'Products', icon: Croissant },
  { key: 'recipes', to: '/recipes', label: 'Recipes', icon: BookOpen },
  { key: 'production', to: '/production', label: 'Production', icon: Flame },
  { key: 'costing', to: '/costing', label: 'Costing', icon: Calculator },
  { key: 'suppliers', to: '/suppliers', label: 'Suppliers', icon: Truck },
  { key: 'purchases', to: '/purchases', label: 'Purchases', icon: ShoppingBag },
  { key: 'reports', to: '/reports', label: 'Reports', icon: BarChart3 },
  { key: 'settings', to: '/settings', label: 'Settings', icon: Settings },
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
  const visibleItems = navItems.filter((item) => canAccessRoute(role, item.key));

  return (
    <div className="h-screen overflow-hidden flex bg-stone-50 text-stone-900">
      <aside className="w-60 h-full shrink-0 border-r border-stone-200 bg-white flex flex-col">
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
          {visibleItems.map(({ to, label, icon: Icon }) => (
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
              {label}
            </NavLink>
          ))}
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
