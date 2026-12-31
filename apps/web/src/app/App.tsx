import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { canAccessRoute, type AppRouteKey } from '@bakery/shared';
import { AppLayout } from '@/components/layout/AppLayout';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { DashboardSkeleton, PageSkeleton } from '@/components/ui/Skeleton';
import { AccessPendingPage } from '@/features/auth/AccessPendingPage';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/NotFoundPage';

const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ExpensesPage = lazy(() => import('@/features/accounts/ExpensesPage').then((m) => ({ default: m.ExpensesPage })));
const MySalaryPage = lazy(() => import('@/features/accounts/MySalaryPage').then((m) => ({ default: m.MySalaryPage })));
const SalariesPage = lazy(() => import('@/features/accounts/SalariesPage').then((m) => ({ default: m.SalariesPage })));
const ComplaintsPage = lazy(() => import('@/features/complaints/ComplaintsPage').then((m) => ({ default: m.ComplaintsPage })));
const CostingPage = lazy(() => import('@/features/costing/CostingPage').then((m) => ({ default: m.CostingPage })));
const DeliveriesPage = lazy(() => import('@/features/delivery/DeliveriesPage').then((m) => ({ default: m.DeliveriesPage })));
const DeliveryCustomersPage = lazy(() => import('@/features/delivery/DeliveryCustomersPage').then((m) => ({ default: m.DeliveryCustomersPage })));
const DeliveryMetricsPage = lazy(() => import('@/features/delivery/DeliveryMetricsPage').then((m) => ({ default: m.DeliveryMetricsPage })));
const DisplayStockPage = lazy(() => import('@/features/display/DisplayStockPage').then((m) => ({ default: m.DisplayStockPage })));
const MarginReportsPage = lazy(() => import('@/features/margins/MarginReportsPage').then((m) => ({ default: m.MarginReportsPage })));
const PantryPage = lazy(() => import('@/features/pantry/PantryPage').then((m) => ({ default: m.PantryPage })));
const BakeRequestsPage = lazy(() => import('@/features/production/BakeRequestsPage').then((m) => ({ default: m.BakeRequestsPage })));
const ProductionPage = lazy(() => import('@/features/production/ProductionPage').then((m) => ({ default: m.ProductionPage })));
const ProductsPage = lazy(() => import('@/features/products/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const PurchaseRequestsPage = lazy(() => import('@/features/purchases/PurchaseRequestsPage').then((m) => ({ default: m.PurchaseRequestsPage })));
const PurchasesPage = lazy(() => import('@/features/purchases/PurchasesPage').then((m) => ({ default: m.PurchasesPage })));
const AllergensPage = lazy(() => import('@/features/quality/AllergensPage').then((m) => ({ default: m.AllergensPage })));
const CompliancePage = lazy(() => import('@/features/quality/CompliancePage').then((m) => ({ default: m.CompliancePage })));
const HygieneChecksPage = lazy(() => import('@/features/quality/HygieneChecksPage').then((m) => ({ default: m.HygieneChecksPage })));
const RecipeApprovalsPage = lazy(() => import('@/features/recipes/RecipeApprovalsPage').then((m) => ({ default: m.RecipeApprovalsPage })));
const RecipesPage = lazy(() => import('@/features/recipes/RecipesPage').then((m) => ({ default: m.RecipesPage })));
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const AuditLogPage = lazy(() => import('@/features/audit/AuditLogPage').then((m) => ({ default: m.AuditLogPage })));
const MySalesPage = lazy(() => import('@/features/sales/MySalesPage').then((m) => ({ default: m.MySalesPage })));
const SalesPage = lazy(() => import('@/features/sales/SalesPage').then((m) => ({ default: m.SalesPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const SuppliersPage = lazy(() => import('@/features/suppliers/SuppliersPage').then((m) => ({ default: m.SuppliersPage })));

function PageLoader() {
  return <PageSkeleton />;
}

function RoleRoute({ routeKey, children }: { routeKey: AppRouteKey; children: ReactNode }) {
  const { role } = useAuth();
  if (!canAccessRoute(role, routeKey)) {
    return <Navigate to="/" replace />;
  }
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}

const KNOWN_APP_PATHS = [
  '/sales',
  '/my-sales',
  '/display-stock',
  '/deliveries',
  '/delivery-customers',
  '/delivery-metrics',
  '/pantry',
  '/products',
  '/recipes',
  '/recipe-approvals',
  '/production',
  '/bake-requests',
  '/costing',
  '/margins',
  '/expenses',
  '/salaries',
  '/my-salary',
  '/complaints',
  '/suppliers',
  '/purchases',
  '/purchase-requests',
  '/hygiene',
  '/allergens',
  '/compliance',
  '/reports',
  '/audit-log',
  '/settings',
];

function AuthenticatedApp() {
  const { session, profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas p-6 lg:p-10 max-w-[1440px] mx-auto">
        <DashboardSkeleton />
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/login/:roleSlug" element={<LoginPage />} />
        {KNOWN_APP_PATHS.map((path) => (
          <Route key={path} path={path} element={<Navigate to="/login" replace />} />
        ))}
        <Route path="*" element={<NotFoundPage to="/login" actionLabel="Go to sign in" />} />
      </Routes>
    );
  }

  if (!profile) {
    return <AccessPendingPage />;
  }

  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/login/:roleSlug" element={<Navigate to="/" replace />} />
      <Route element={<AppLayout />}>
        <Route
          path="/"
          element={
            <Suspense fallback={<DashboardSkeleton />}>
              <DashboardPage />
            </Suspense>
          }
        />
        <Route
          path="/sales"
          element={
            <RoleRoute routeKey="sales">
              <SalesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/my-sales"
          element={
            <RoleRoute routeKey="my_sales">
              <MySalesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/display-stock"
          element={
            <RoleRoute routeKey="display">
              <DisplayStockPage />
            </RoleRoute>
          }
        />
        <Route
          path="/deliveries"
          element={
            <RoleRoute routeKey="deliveries">
              <DeliveriesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/delivery-customers"
          element={
            <RoleRoute routeKey="delivery_customers">
              <DeliveryCustomersPage />
            </RoleRoute>
          }
        />
        <Route
          path="/delivery-metrics"
          element={
            <RoleRoute routeKey="delivery_metrics">
              <DeliveryMetricsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/pantry"
          element={
            <RoleRoute routeKey="pantry">
              <PantryPage />
            </RoleRoute>
          }
        />
        <Route
          path="/products"
          element={
            <RoleRoute routeKey="products">
              <ProductsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/recipes"
          element={
            <RoleRoute routeKey="recipes">
              <RecipesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/recipe-approvals"
          element={
            <RoleRoute routeKey="recipe_approvals">
              <RecipeApprovalsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/production"
          element={
            <RoleRoute routeKey="production">
              <ProductionPage />
            </RoleRoute>
          }
        />
        <Route
          path="/bake-requests"
          element={
            <RoleRoute routeKey="bake_requests">
              <BakeRequestsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/costing"
          element={
            <RoleRoute routeKey="costing">
              <CostingPage />
            </RoleRoute>
          }
        />
        <Route
          path="/margins"
          element={
            <RoleRoute routeKey="margins">
              <MarginReportsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/expenses"
          element={
            <RoleRoute routeKey="expenses">
              <ExpensesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/salaries"
          element={
            <RoleRoute routeKey="salaries">
              <SalariesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/my-salary"
          element={
            <RoleRoute routeKey="my_salary">
              <MySalaryPage />
            </RoleRoute>
          }
        />
        <Route
          path="/complaints"
          element={
            <RoleRoute routeKey="complaints">
              <ComplaintsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/suppliers"
          element={
            <RoleRoute routeKey="suppliers">
              <SuppliersPage />
            </RoleRoute>
          }
        />
        <Route
          path="/purchases"
          element={
            <RoleRoute routeKey="purchases">
              <PurchasesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/purchase-requests"
          element={
            <RoleRoute routeKey="purchase_requests">
              <PurchaseRequestsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/hygiene"
          element={
            <RoleRoute routeKey="hygiene">
              <HygieneChecksPage />
            </RoleRoute>
          }
        />
        <Route
          path="/allergens"
          element={
            <RoleRoute routeKey="allergens">
              <AllergensPage />
            </RoleRoute>
          }
        />
        <Route
          path="/compliance"
          element={
            <RoleRoute routeKey="compliance">
              <CompliancePage />
            </RoleRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <RoleRoute routeKey="reports">
              <ReportsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/audit-log"
          element={
            <RoleRoute routeKey="audit_log">
              <AuditLogPage />
            </RoleRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <RoleRoute routeKey="settings">
              <SettingsPage />
            </RoleRoute>
          }
        />
        <Route path="*" element={<NotFoundPage embedded />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AuthenticatedApp />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
