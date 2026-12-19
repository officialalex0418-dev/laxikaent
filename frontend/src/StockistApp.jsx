import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Spinner } from '@/components/ui';
import DashboardLayout from '@/layouts/DashboardLayout';
import {
  LayoutDashboard, Building2, Users, Wallet, Settings,
  Boxes, Truck, TrendingUp, FileText, CalendarCheck, CalendarOff,
  PackageCheck, Calculator, MapPin, User, RotateCcw, Undo2, ShoppingBag
} from 'lucide-react';

// Stockist & Staff
import StockistOwnerDashboard from '@/pages/stockist/StockistOwnerDashboard';
import StockistEmployeeDashboard from '@/pages/stockist/StockistEmployeeDashboard';
import StockistDashboard from '@/pages/stockist/StockistDashboard';
import StockistAccountManager from '@/pages/stockist/StockistAccountManager';
import StaffList from '@/pages/company/StaffList';
import LiveTracking from '@/pages/company/LiveTracking';
import AttendancePage from '@/pages/company/Attendance';
import Leaves from '@/pages/company/Leaves';
import SalesTracker from '@/pages/company/SalesTracker';
import SalesInvoiceList from '@/pages/shared/SalesInvoiceList';
import SalesReturnList from '@/pages/shared/SalesReturnList';
import PurchaseList from '@/pages/shared/PurchaseList';
import PurchaseReturnList from '@/pages/shared/PurchaseReturnList';
import PurchaseOrderList from '@/pages/shared/PurchaseOrderList';
import StockistDispatchPayment from '@/pages/stockist/StockistDispatchPayment';
import InventoryPage from '@/pages/company/Inventory';
import Distributors from '@/pages/company/Distributors';
import DistributorDetails from '@/pages/company/DistributorDetails';
import Vendors from '@/pages/company/Vendors';
import VendorDetails from '@/pages/company/VendorDetails';
import CompanyPayroll from '@/pages/company/Payroll';
import Reports from '@/pages/company/Reports';
import CompanyConfiguration from '@/pages/company/Configuration';
import CompanyDesignations from '@/pages/company/Designations';
import CompanyBranches from '@/pages/company/Branches';
import CompanyShifts from '@/pages/company/Shifts';
import CompanyTargets from '@/pages/company/Targets';
import CompanyDepartments from '@/pages/company/Departments';
import CompanyLeavesConfig from '@/pages/company/LeavesConfig';
import HolidayCalendar from '@/pages/company/HolidayCalendar';
import CompanySettings from '@/pages/company/Settings';
import CompanyEditProfile from '@/pages/company/EditProfile';
import StaffDashboard from '@/pages/staff/Dashboard';
import ChangePassword from '@/pages/auth/ChangePassword';

function Protected({ roles, children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.needsPasswordChange) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) {
    if (roles.includes('STOCKIST') && user.stockist && ['STOCKIST', 'COMPANY_MANAGER', 'STAFF'].includes(user.role)) {
      return children;
    }
    return <Navigate to="/stockist" replace />;
  }
  return children;
}

const stockistNav = [
  { to: '/stockist', label: 'Dashboard', icon: LayoutDashboard, end: true },
  {
    to: '/stockist/hr',
    label: 'HR',
    icon: Users,
    children: [
      { to: '/stockist/Staff', label: 'Employees' },
      { to: '/stockist/tracking', label: 'Live Tracking' },
      { to: '/stockist/attendance', label: 'Attendance Management' },
      { to: '/stockist/leaves', label: 'Leave Management' },
      { to: '/stockist/payroll', label: 'Payroll' }
    ]
  },
  { to: '/stockist/inventory', label: 'Inventory', icon: Boxes },
  {
    to: '/stockist/sales-section',
    label: 'Sales',
    icon: TrendingUp,
    children: [
      { to: '/stockist/sales', label: 'Order Management' },
      { to: '/stockist/sales-invoices', label: 'Sales Invoice' },
      { to: '/stockist/sales-return', label: 'Sales Return' }
    ]
  },
  {
    to: '/stockist/purchase-section',
    label: 'Purchase',
    icon: Building2,
    children: [
      { to: '/stockist/purchase', label: 'Purchase Entry' },
      { to: '/stockist/purchase-return', label: 'Purchase Return' },
      { to: '/stockist/purchase-orders', label: 'Purchase Order' }
    ]
  },
  { to: '/stockist/outlets', label: 'Outlets', icon: Truck },
  { to: '/stockist/vendors', label: 'Vendor', icon: Building2 },
  { to: '/stockist/reports', label: 'Report', icon: FileText },
  { to: '/stockist/configuration', label: 'Configuration', icon: Settings },
  { to: '/stockist/settings', label: 'Profile', icon: User },
];

export default function StockistApp() {
  const { user } = useAuth();

  const hasFeature = (feature) => {
    if (['SUPER_ADMIN', 'ADMIN_EMPLOYEE'].includes(user?.role)) return true;
    const features = user?.company?.package?.features || {};
    if (feature === 'distributorManagement') {
      return features.distributorManagement !== false;
    }
    return !!features[feature];
  };

  const filteredStockistNav = stockistNav.map(item => {
    if (!item.children) return item;
    const filteredChildren = item.children.filter(child => {
      if (user?.role === 'STOCKIST' || user?.role === 'COMPANY_MANAGER') return true;
      const perms = user?.designation?.permissions;
      if (!perms) return false;
      if (child.to === '/stockist/Staff') return !!perms.staff;
      if (child.to === '/stockist/tracking') return !!perms.liveTracking;
      if (child.to === '/stockist/attendance') return !!perms.attendance;
      if (child.to === '/stockist/leaves') return !!perms.leaves;
      if (child.to === '/stockist/payroll') return !!perms.payroll;
      if (child.to === '/stockist/sales') return !!perms.salesTracker;
      if (child.to === '/stockist/sales-invoices') return !!perms.salesTracker;
      if (child.to === '/stockist/sales-return') return !!perms.salesTracker;
      if (child.to === '/stockist/purchase') return !!perms.vendors;
      if (child.to === '/stockist/purchase-return') return !!perms.vendors;
      if (child.to === '/stockist/purchase-orders') return !!perms.vendors;
      return true;
    });
    return { ...item, children: filteredChildren };
  }).filter(item => {
    if (user?.role === 'STOCKIST' || user?.role === 'COMPANY_MANAGER') return true;
    if (item.children && item.children.length === 0) return false;
    if (['/stockist', '/stockist/settings'].includes(item.to)) return true;

    const perms = user?.designation?.permissions;
    if (!perms) return false;

    if (item.to === '/stockist/inventory') return !!perms.inventory;
    if (item.to === '/stockist/outlets') return !!perms.distributors;
    if (item.to === '/stockist/vendors') return !!perms.vendors;
    if (item.to === '/stockist/reports') return !!perms.reports;
    if (item.to === '/stockist/configuration') return !!perms.configuration;

    return true;
  });

  return (
    <Routes>
      <Route path="/change-password" element={<ChangePassword />} />
      <Route
        path="/stockist"
        element={
          <Protected roles={['STOCKIST', 'COMPANY_MANAGER', 'STAFF']}>
            <DashboardLayout title="Stockist Panel" nav={filteredStockistNav} />
          </Protected>
        }
      >
        <Route index element={user?.role === 'STAFF' ? <Navigate to="Staff" replace /> : <StockistOwnerDashboard />} />
        <Route path="accounts" element={<StockistAccountManager />} />
        <Route path="Staff" element={user?.role === 'STAFF' ? <StockistEmployeeDashboard /> : <StaffList />} />
        <Route path="tracking" element={<LiveTracking />} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="leaves" element={<Leaves />} />
        <Route path="payroll" element={<CompanyPayroll />} />
        <Route path="sales" element={<SalesTracker />} />
        <Route path="sales-invoices" element={<SalesInvoiceList />} />
        <Route path="sales-return" element={<SalesReturnList />} />
        <Route path="dispatch-payment" element={<StockistDispatchPayment />} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="purchase" element={<PurchaseList />} />
        <Route path="purchase-return" element={<PurchaseReturnList />} />
        <Route path="purchase-orders" element={<PurchaseOrderList />} />
        <Route path="outlets" element={<Distributors />} />
        <Route path="outlets/:id" element={<DistributorDetails />} />
        <Route path="vendors" element={<Vendors />} />
        <Route path="vendors/:id" element={<VendorDetails />} />
        <Route path="reports" element={<Reports />} />
        <Route path="configuration">
          <Route index element={<CompanyConfiguration />} />
          <Route path="designations" element={<CompanyDesignations />} />
          <Route path="branches" element={<CompanyBranches />} />
          <Route path="shifts" element={<CompanyShifts />} />
          <Route path="targets" element={<CompanyTargets />} />
          <Route path="departments" element={<CompanyDepartments />} />
          <Route path="leaves" element={<CompanyLeavesConfig />} />
          <Route path="holidays" element={<HolidayCalendar />} />
        </Route>
        <Route path="settings" element={<CompanySettings />} />
        <Route path="settings/edit" element={<CompanyEditProfile />} />
      </Route>
      <Route path="*" element={<Navigate to="/stockist" replace />} />
    </Routes>
  );
}
}
