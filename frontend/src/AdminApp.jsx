import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/ui';
import DashboardLayout from '@/layouts/DashboardLayout';
import {
  LayoutDashboard, Users, Package, Settings, ShieldCheck, Store
} from 'lucide-react';

// Super Admin pages
import SuperAdminDashboard from '@/pages/superadmin/SuperAdminDashboard';
import AdminEmployeeDashboard from '@/pages/superadmin/AdminEmployeeDashboard';
import Stockists from '@/pages/superadmin/Stockists';
import Packages from '@/pages/superadmin/Packages';
import SystemEmployees from '@/pages/superadmin/SystemEmployees';
import StockistEmployees from '@/pages/superadmin/StockistEmployees';
import AuditLogs from '@/pages/superadmin/AuditLogs';
import AdminSettings from '@/pages/superadmin/AdminSettings';
import ChangePassword from '@/pages/auth/ChangePassword';

function Protected({ roles, children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.needsPasswordChange) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/admin" replace />;
  return children;
}

const adminNav = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/stockists', label: 'Stockists', icon: Store },
  { to: '/admin/packages', label: 'Packages', icon: Package },
  { to: '/admin/employees', label: 'System Employees', icon: Users },
  { to: '/admin/stockist-staff', label: 'Stockist Staff', icon: Users },
  { to: '/admin/audit-logs', label: 'Audit Logs', icon: ShieldCheck },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

export default function AdminApp() {
  const { user } = useAuth();

  const filteredAdminNav = adminNav.filter(item => {
    if (user?.role === 'SUPER_ADMIN') return true;
    if (user?.role === 'ADMIN_EMPLOYEE') {
      const perms = user.designation?.permissions || {};
      if (item.to === '/admin/stockists') return perms.companies;
      if (item.to === '/admin/packages') return perms.packages;
      if (item.to === '/admin/employees') return perms.systemEmployees;
      if (item.to === '/admin/stockist-staff') return perms.companyStaff;
    }
    return true;
  });

  return (
    <Routes>
      <Route path="/change-password" element={<ChangePassword />} />
      <Route
        path="/admin"
        element={
          <Protected roles={['SUPER_ADMIN', 'ADMIN_EMPLOYEE']}>
            <DashboardLayout title="Admin Panel" nav={filteredAdminNav} />
          </Protected>
        }
      >
        <Route index element={user?.role === 'ADMIN_EMPLOYEE' ? <AdminEmployeeDashboard /> : <SuperAdminDashboard />} />
        <Route path="stockists" element={<Stockists />} />
        <Route path="packages" element={<Packages />} />
        <Route path="employees" element={<SystemEmployees />} />
        <Route path="stockist-staff" element={<StockistEmployees />} />
        <Route path="audit-logs" element={<AuditLogs />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
