import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { canAccessRoute, type AppRouteKey } from '@bakery/shared';
import { AppLayout } from '@/components/layout/AppLayout';
import { AccessPendingPage } from '@/features/auth/AccessPendingPage';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { CostingPage } from '@/features/costing/CostingPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { PantryPage } from '@/features/pantry/PantryPage';
import { ProductionPage } from '@/features/production/ProductionPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { PurchasesPage } from '@/features/purchases/PurchasesPage';
import { RecipesPage } from '@/features/recipes/RecipesPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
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
          path="/production"
          element={
            <RoleRoute routeKey="production">
              <ProductionPage />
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
