import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  Calculator,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Croissant,
  FileCheck2,
  Flame,
  Gauge,
  History,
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
import { canAccessRoute, ROLE_META, type AppRouteKey } from '@bakery/shared';
import { Accordion, MorphIcon } from '@/components/ui/Motion';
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
  { key: 'audit_log', to: '/audit-log', label: 'Audit Log', icon: History, group: 'quality' },
  { key: 'settings', to: '/settings', label: 'Settings', icon: Settings, group: 'quality' },
];

const NAV_GROUPS: { id: 'sales' | 'kitchen' | 'finance' | 'quality'; label: string }[] = [
  { id: 'sales', label: 'Sales & delivery' },
  { id: 'kitchen', label: 'Kitchen & pantry' },
  { id: 'finance', label: 'Finance & supply' },
  { id: 'quality', label: 'Quality & admin' },
];

export function AppLayout() {
  const { profile, user, role, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOut();
    navigate('/login', { replace: true });
  }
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
          `h-9 flex items-center gap-2.5 px-3 rounded-lg text-[14px] leading-5 transition-colors ${
            isActive
              ? 'bg-accent-soft text-accent font-medium border border-accent/15'
              : 'text-ink-secondary hover:bg-raised hover:text-ink font-normal border border-transparent'
          }`
        }
      >
        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
        <span className="truncate">{displayLabel}</span>
      </NavLink>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex bg-canvas text-ink print:h-auto print:overflow-visible print:block print:bg-white">
      <aside className="w-[248px] h-full shrink-0 border-r border-line bg-sidebar flex flex-col print:hidden">
        {/* Flat product mark + wordmark */}
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-line shrink-0">
          <div className="w-7 h-7 rounded-md bg-accent text-white flex items-center justify-center shrink-0">
            <Croissant className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </div>
          <div className="min-w-0">
            <p className="text-[15px] font-medium leading-tight text-ink truncate">Bakery Manager</p>
            <p className="text-xs text-ink-muted leading-tight mt-0.5 truncate">Daily ledger</p>
          </div>
        </div>

        <nav className="flex-1 p-3 overflow-y-auto">
          {!useGroupedNav ? (
            <div className="space-y-0.5">{visibleItems.map(renderNavLink)}</div>
          ) : (
            <div>
              <div className="space-y-0.5">
                {visibleItems.filter((item) => item.group === 'top').map(renderNavLink)}
              </div>
              {NAV_GROUPS.map((grp) => {
                const groupItems = visibleItems.filter((item) => item.group === grp.id);
                if (groupItems.length === 0) return null;
                const hasActive = groupItems.some((item) => location.pathname === item.to);
                const isOpen = hasActive || Boolean(openGroups[grp.id]);
                return (
                  <div key={grp.id} className="mt-5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenGroups((prev) => ({ ...prev, [grp.id]: !isOpen }))}
                      className="w-full h-7 flex items-center justify-between px-3 text-xs font-medium text-ink-muted hover:text-ink transition-colors ledger-press"
                    >
                      <span>{grp.label}</span>
                      <MorphIcon
                        active={isOpen}
                        rotate
                        className="w-3.5 h-3.5"
                        first={<ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />}
                      />
                    </button>
                    <Accordion open={isOpen}>
                      <div className="space-y-0.5 mt-1">{groupItems.map(renderNavLink)}</div>
                    </Accordion>
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-line space-y-3 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <p className="text-[13px] font-medium text-ink truncate">
              {profile?.full_name || user?.email || 'Signed in'}
            </p>
            <div className="flex items-center justify-between gap-2">
              {user?.email && (
                <p className="text-xs text-ink-muted truncate">{user.email}</p>
              )}
              {role && (
                <span className="ticket-chip shrink-0">
                  {ROLE_META[role].shortLabel}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-8 inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface hover:bg-raised text-ink-secondary hover:text-ink text-[13px] font-medium transition-colors active:scale-[0.98]"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
        <main className="flex-1 overflow-y-auto min-h-0">
          <div className="p-6 lg:p-8 max-w-[1440px] w-full h-full mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
