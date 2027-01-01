import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UserRole } from './types/models';
import { AppLayout } from './components/layout/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { SuperAdminDashboardPage } from './pages/SuperAdminDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { FormBuilderPage } from './pages/superadmin/FormBuilderPage';
import { FormTemplatesPage } from './pages/superadmin/FormTemplatesPage';
import { AdminManagementPage } from './pages/superadmin/AdminManagementPage';
import { DatabaseViewerPage } from './pages/superadmin/DatabaseViewerPage';
import {
  ActivityLogsPage,
  ProfilePage,
} from './pages/ProfileAndSystemPages';
import { EquipmentClassificationPage } from './pages/admin/EquipmentClassificationPage';
import { UserManagementPage } from './pages/admin/UserManagementPage';
import { DistributionsPage } from './pages/admin/DistributionsPage';
import { DistributionDetailPage } from './pages/admin/DistributionDetailPage';
import { EquipmentManagementPage } from './pages/admin/EquipmentManagementPage';
import { PendingApprovalsPage } from './pages/admin/PendingApprovalsPage';
import {
  UserDashboardPage,
  UserFormsListPage,
  UserSubUsersPage,
} from './pages/user/UserDashboardAndFormsPage';
import { UserFillFormPage } from './pages/user/UserFillFormPage';
import { SubmissionsExplorerPage } from './pages/SubmissionsExplorerPage';
import { AnalyticsReportsPage } from './pages/AnalyticsReportsPage';

function homeRouteForRole(role: UserRole): string {
  if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
  if (role === 'ADMIN') return '/admin/dashboard';
  return '/user/dashboard';
}

const ProtectedRoute: React.FC<{
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}> = ({ allowedRoles, children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-sm text-muted">
        Verifying session credentials...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={homeRouteForRole(user.role)} replace />;
  }
  return <>{children}</>;
};

const RootRedirect: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={homeRouteForRole(user.role)} replace />;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<RootRedirect />} />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            {/* Shared Authenticated Profile */}
            <Route path="/profile" element={<ProfilePage />} />

            {/* SUPER ADMIN ROUTES (11 Nav Items per PRD §3.1) */}
            <Route
              path="/super-admin/dashboard"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <SuperAdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/form-builder"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <FormBuilderPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/templates"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <FormTemplatesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/admins"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <AdminManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/database"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <DatabaseViewerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/users"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <UserManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/equipment"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <EquipmentManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/distributions"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <DistributionsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/distributions/:distributionId"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <DistributionDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/submissions"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <SubmissionsExplorerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/analytics"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <AnalyticsReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/activity-logs"
              element={
                <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                  <ActivityLogsPage />
                </ProtectedRoute>
              }
            />

            {/* ADMIN ROUTES (9 Nav Items per PRD §3.2) */}
            <Route
              path="/admin/dashboard"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/distributions"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <DistributionsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/templates"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <FormTemplatesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/distributions/:distributionId"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <DistributionDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/equipment"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <EquipmentManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/approvals"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <PendingApprovalsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/classifications"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <EquipmentClassificationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <UserManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/submissions"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <SubmissionsExplorerPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/analytics"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AnalyticsReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/my-forms"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <UserFormsListPage presetFilter="ALL" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/my-forms/:formId"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <UserFillFormPage />
                </ProtectedRoute>
              }
            />

            {/* USER ROUTES (5 Nav Items per PRD §3.3) */}
            <Route
              path="/user/dashboard"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/user/forms"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserFormsListPage presetFilter="ALL" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/user/pending"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserFormsListPage presetFilter="PENDING_ALL" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/user/completed"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserFormsListPage presetFilter="SUBMITTED" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/user/forms/:formId"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserFillFormPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/user/sub-users"
              element={
                <ProtectedRoute allowedRoles={['USER']}>
                  <UserSubUsersPage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<RootRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
