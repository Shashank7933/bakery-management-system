import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { canAccessRoute, type AppRouteKey } from '@bakery/shared';
import { AppLayout } from '@/components/layout/AppLayout';
import { AccessPendingPage } from '@/features/auth/AccessPendingPage';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { ExpensesPage } from '@/features/accounts/ExpensesPage';
import { MySalaryPage } from '@/features/accounts/MySalaryPage';
import { SalariesPage } from '@/features/accounts/SalariesPage';
import { ComplaintsPage } from '@/features/complaints/ComplaintsPage';
import { CostingPage } from '@/features/costing/CostingPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { DeliveriesPage } from '@/features/delivery/DeliveriesPage';
import { DeliveryCustomersPage } from '@/features/delivery/DeliveryCustomersPage';
import { DeliveryMetricsPage } from '@/features/delivery/DeliveryMetricsPage';
import { DisplayStockPage } from '@/features/display/DisplayStockPage';
import { MarginReportsPage } from '@/features/margins/MarginReportsPage';
import { PantryPage } from '@/features/pantry/PantryPage';
import { BakeRequestsPage } from '@/features/production/BakeRequestsPage';
import { ProductionPage } from '@/features/production/ProductionPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { PurchaseRequestsPage } from '@/features/purchases/PurchaseRequestsPage';
import { PurchasesPage } from '@/features/purchases/PurchasesPage';
import { AllergensPage } from '@/features/quality/AllergensPage';
import { CompliancePage } from '@/features/quality/CompliancePage';
import { HygieneChecksPage } from '@/features/quality/HygieneChecksPage';
import { RecipeApprovalsPage } from '@/features/recipes/RecipeApprovalsPage';
import { RecipesPage } from '@/features/recipes/RecipesPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { MySalesPage } from '@/features/sales/MySalesPage';
import { SalesPage } from '@/features/sales/SalesPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { SuppliersPage } from '@/features/suppliers/SuppliersPage';

function RoleRoute({ routeKey, children }: { routeKey: AppRouteKey; children: ReactNode }) {
  const { role } = useAuth();
  if (!canAccessRoute(role, routeKey)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AuthenticatedApp() {
  const { session, profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center text-sm text-stone-500">
        Checking session...
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/login/:roleSlug" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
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
        <Route path="/" element={<DashboardPage />} />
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
          path="/settings"
          element={
            <RoleRoute routeKey="settings">
              <SettingsPage />
            </RoleRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </BrowserRouter>
  );
}
