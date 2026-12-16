import { useEffect, useState, useCallback } from 'react';
import {
  LayoutGrid, Clock, CreditCard, FileText, ArrowUpRight, Inbox,
  Receipt, Users, Layers, Plus, Download, Filter, Calendar, Pencil, Trash2, Wallet
} from 'lucide-react';
import { api } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Badge, Select, Textarea, DatePicker } from '@/components/ui';
import { formatDate, toLocalDateString } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { adToBs, bsToAd, getBsMonthInfo } from '@/lib/nepaliDate';
import PayrollManager from '@/components/PayrollManager';
import * as XLSX from 'xlsx';

const emptyExpense = { title: '', category: 'MISC', amount: 0, expenseDate: '', paymentMethod: 'CASH', paidTo: '', remarks: '' };
const emptyPayment = { distributorId: '', amount: 0, method: 'CASH', remarks: '', paymentDate: '', chequeDetails: { number: '', bankName: '', depositDate: '', maturityDate: '' } };

const formatDisplayMoney = (val, maxDecimals = 3) => {
  const num = Number(val || 0);
  return `NPR ${num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals
  })}`;
};

export default function StockistAccountManager() {
  const { user } = useAuth();
  const dateFormat = user?.company?.settings?.dateFormat || user?.stockist?.settings?.dateFormat || 'BS';

  // Tabs: 'dashboard' | 'analytics' | 'payments' | 'expenses'
  const [activeTab, setActiveTab] = useState('dashboard');
  const [reportType, setReportType] = useState('PROFIT_LOSS');

  // Custom Date Range State
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Data States
  const [loading, setLoading] = useState(true);
  const [outlets, setOutlets] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [payrolls, setPayrolls] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [adjustments, setAdjustments] = useState([]);

  // Modals & Forms
  const [modal, setModal] = useState(null); // 'payment' | 'expense' | 'adjustment'
  const [editingExpense, setEditingExpense] = useState(null);
  const [payForm, setPayForm] = useState(emptyPayment);
  const [expenseForm, setExpenseForm] = useState(emptyExpense);
  const [adjustmentForm, setAdjustmentForm] = useState({
    vendorId: '',
    claimType: 'Discount',
    customClaimType: '',
    amount: 0,
    paymentMode: 'Balance Adjustment',
    chequeDetails: { bankName: '', number: '', issueDate: '', depositDate: '' },
    remarks: '',
    adjustmentDate: ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        limit: 10000
      };

      const [distRes, invRes, purRes, payRes, expRes, payrRes, stockRes, vendRes, adjRes] = await Promise.all([
        api.get('/distributors', { params: { limit: 10000 } }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/sales-invoices', { params }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/purchases', { params }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/payments', { params }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/expenses', { params }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/payroll', { params: { limit: 10000 } }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/inventory', { params: { limit: 10000 } }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/vendors', { params: { limit: 10000 } }).catch(() => ({ data: { data: { items: [] } } })),
        api.get('/vendor-adjustments', { params }).catch(() => ({ data: { data: { items: [] } } }))
      ]);

      setOutlets(distRes.data?.data?.items || []);
      setInvoices(invRes.data?.data?.items || []);
      setPurchases(purRes.data?.data?.items || []);
      setPayments(payRes.data?.data?.items || []);
      setExpenses(expRes.data?.data?.items || []);
      setPayrolls(payrRes.data?.data?.items || payrRes.data?.data?.results || []);
      setInventoryItems(stockRes.data?.data?.items || []);
      setVendors(vendRes.data?.data?.items || vendRes.data?.data || []);
      setAdjustments(adjRes.data?.data?.items || []);
    } catch (err) {
      console.error('Failed to load accounting data', err);
      setError('Failed to load accounting records. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => { loadData(); }, [loadData]);

  // Quick Preset Handlers
  const handleSetPreset = (type) => {
    const now = new Date();
    const todayStr = toLocalDateString(now);

    if (type === 'TODAY') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (type === 'THIS_MONTH') {
      if (dateFormat === 'BS') {
        const bsNow = adToBs(now);
        const startBsStr = `${bsNow.year}-${String(bsNow.month).padStart(2, '0')}-01`;
        const endBsStr = bsNow.formatted;
        setFromDate(toLocalDateString(bsToAd(startBsStr)));
        setToDate(toLocalDateString(bsToAd(endBsStr)));
      } else {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        setFromDate(toLocalDateString(start));
        setToDate(todayStr);
      }
    } else if (type === 'LAST_MONTH') {
      if (dateFormat === 'BS') {
        const bsNow = adToBs(now);
        let lastMonth = bsNow.month - 1;
        let lastMonthYear = bsNow.year;
        if (lastMonth === 0) {
          lastMonth = 12;
          lastMonthYear -= 1;
        }
        const monthInfo = getBsMonthInfo(lastMonthYear, lastMonth);
        const daysInLastMonth = monthInfo ? monthInfo.daysInMonth : 30; // fallback

        const startBsStr = `${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-01`;
        const endBsStr = `${lastMonthYear}-${String(lastMonth).padStart(2, '0')}-${String(daysInLastMonth).padStart(2, '0')}`;

        setFromDate(toLocalDateString(bsToAd(startBsStr)));
        setToDate(toLocalDateString(bsToAd(endBsStr)));
      } else {
        const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const end = new Date(now.getFullYear(), now.getMonth(), 0);
        setFromDate(toLocalDateString(start));
        setToDate(toLocalDateString(end));
      }
    } else if (type === 'CLEAR') {
      setFromDate(''); setToDate('');
    }
  };

  // Has live data flag
  const hasRecords = invoices.length > 0 || purchases.length > 0 || payments.length > 0 || expenses.length > 0;

  // 1. Sales Amount
  const totalSalesAmount = invoices.reduce((sum, inv) => sum + (Number(inv.netTotal || inv.totalAmount) || 0), 0);

  // Inventory Cost Map
  const invMapById = {};
  const invMapByName = {};
  (inventoryItems || []).forEach(p => {
    if (p._id) invMapById[p._id.toString()] = Number(p.costPrice) || 0;
    if (p.productName) invMapByName[p.productName.trim().toLowerCase()] = Number(p.costPrice) || 0;
  });

  // 2. Cost of Goods Sold
  let computedCOGS = 0;
  invoices.forEach(inv => {
    (inv.items || []).forEach(item => {
      let costPrice = Number(item.costPrice || 0);

      if (!costPrice && item.product) {
        if (typeof item.product === 'object' && item.product.costPrice) {
          costPrice = Number(item.product.costPrice) || 0;
        } else if (invMapById[item.product.toString()]) {
          costPrice = invMapById[item.product.toString()];
        }
      }

      if (!costPrice && item.productName) {
        const norm = item.productName.trim().toLowerCase();
        if (invMapByName[norm] !== undefined) {
          costPrice = invMapByName[norm];
        }
      }

      if (!costPrice && item.mrp) {
        costPrice = Number(item.mrp) || 0;
      }

      const qty = Number(item.quantity) || 1;
      computedCOGS += (costPrice * qty);
    });
  });
  const totalPurchaseCostOfSoldGoods = computedCOGS;

  // 3. Gross Margin
  const grossMarginAmount = totalSalesAmount - totalPurchaseCostOfSoldGoods;
  const grossMarginPercentage = totalSalesAmount > 0 ? (grossMarginAmount / totalSalesAmount) * 100 : 0;

  // 4. Total Expenses
  const totalExpensesOfMonth = expenses.reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0);

  // 5. Salary Paid
  const payrollSalarySum = payrolls.reduce((sum, p) => p.status === 'PAID' ? sum + (Number(p.netSalary) || 0) : sum, 0);
  const expenseSalarySum = expenses.reduce((sum, e) => e.category === 'SALARY' ? sum + (Number(e.amount) || 0) : sum, 0);
  const totalSalaryPaidOfMonth = payrollSalarySum + expenseSalarySum;

  // Cash Flow Metrics
  const totalPaymentsReceived = payments.reduce((sum, pay) => sum + (Number(pay.amount) || 0), 0);
  const totalOutstandingDues = outlets.reduce((sum, o) => sum + (Number(o.outstandingBalance) || 0), 0);

  // Vendor Claim Adjustments (Income)
  const totalVendorAdjustments = adjustments.reduce((sum, adj) => sum + (Number(adj.amount) || 0), 0);

  // Net Profit & Margin
  const netProfit = grossMarginAmount + totalVendorAdjustments - totalExpensesOfMonth - totalSalaryPaidOfMonth;
  const netMarginPct = totalSalesAmount > 0 ? (netProfit / totalSalesAmount) * 100 : 0;

  // Bottom 4 Net Summary specific values
  const displaySummarySales = totalSalesAmount;
  const displaySummaryCOGS = totalPurchaseCostOfSoldGoods;

  // Expense Submit
  const submitExpense = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      if (editingExpense) {
        await api.patch(`/expenses/${editingExpense._id}`, expenseForm);
      } else {
        await api.post('/expenses', expenseForm);
      }
      setModal(null);
      setEditingExpense(null);
      setExpenseForm(emptyExpense);
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  const deleteExpense = async (id) => {
    if (!confirm('Are you sure you want to delete this expense record?')) return;
    try {
      await api.delete(`/expenses/${id}`);
      loadData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete expense');
    }
  };

  // Payment Submit
  const submitPayment = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await api.post('/payments', payForm);
      setModal(null);
      setPayForm(emptyPayment);
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  const submitAdjustment = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/vendor-adjustments', adjustmentForm);
      setModal(null);
      setAdjustmentForm({
        vendorId: '',
        claimType: 'Discount',
        customClaimType: '',
        amount: 0,
        paymentMode: 'Balance Adjustment',
        chequeDetails: { bankName: '', number: '', issueDate: '', depositDate: '' },
        remarks: '',
        adjustmentDate: ''
      });
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record adjustment');
    } finally {
      setSaving(false);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    const stockistName = user?.stockist?.name || user?.company?.name || 'Stockist';
    const dateRangeStr = (fromDate && toDate) ? `${fromDate} to ${toDate}` : 'All Time';

    const wb = XLSX.utils.book_new();

    if (reportType === 'PROFIT_LOSS') {
      const dataRows = [
        [`${stockistName.toUpperCase()} — FINANCIAL STATEMENT & PROFIT LOSS`],
        [`Period: ${dateRangeStr}`],
        [`Generated On: ${new Date().toLocaleString()}`],
        [],
        ['Metric', 'Amount (NPR)', 'Percentage (%)'],
        ['Sales Amount', totalSalesAmount, '100.00%'],
        ['Purchase Amount (Cost of Sold Goods)', totalPurchaseCostOfSoldGoods, `${totalSalesAmount > 0 ? ((totalPurchaseCostOfSoldGoods / totalSalesAmount) * 100).toFixed(2) : '0.00'}%`],
        ['Gross Margin', grossMarginAmount, `${grossMarginPercentage.toFixed(2)}%`],
        ['Less: Total Office Expenses', totalExpensesOfMonth, `${totalSalesAmount > 0 ? ((totalExpensesOfMonth / totalSalesAmount) * 100).toFixed(2) : '0.00'}%`],
        ['Less: Total Salary Paid', totalSalaryPaidOfMonth, `${totalSalesAmount > 0 ? ((totalSalaryPaidOfMonth / totalSalesAmount) * 100).toFixed(2) : '0.00'}%`],
        ['NET PROFIT / LOSS', netProfit, `${netMarginPct.toFixed(2)}%`]
      ];

      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Financial Statement');

    } else if (reportType === 'SALES') {
      const dataRows = [
        [`${stockistName.toUpperCase()} — SALES REPORT`],
        [`Period: ${dateRangeStr}`],
        [],
        ['SN', 'Invoice NO', 'Outlet Name', 'Date', 'Payment Method', 'Items Count', 'Net Amount', 'Issued By']
      ];

      invoices.forEach((inv, i) => {
        dataRows.push([
          i + 1,
          inv.invoiceNumber || '—',
          inv.distributor?.name || inv.customerName || 'Outlet',
          formatDate(inv.saleDate || inv.createdAt, dateFormat),
          inv.paymentMethod || 'Credit',
          inv.items?.length || 0,
          Number(inv.netTotal || inv.totalAmount) || 0,
          inv.staff?.name || user?.name || '—'
        ]);
      });

      dataRows.push([]);
      dataRows.push(['TOTAL SALES REVENUE', '', '', '', '', '', totalSalesAmount, '']);

      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Sales Report');

    } else if (reportType === 'PURCHASE') {
      const dataRows = [
        [`${stockistName.toUpperCase()} — PURCHASE REPORT`],
        [`Period: ${dateRangeStr}`],
        [],
        ['SN', 'Purchase NO / Bill NO', 'Vendor Name', 'Date', 'Amount', 'Entry By']
      ];

      purchases.forEach((pur, i) => {
        dataRows.push([
          i + 1,
          pur.purchaseNumber || pur.billNumber || '—',
          pur.vendor?.name || 'Vendor',
          formatDate(pur.purchaseDate || pur.createdAt, dateFormat),
          Number(pur.totalAmount || pur.amount) || 0,
          pur.staff?.name || user?.name || '—'
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Purchase Report');

    } else if (reportType === 'PAYMENTS') {
      const dataRows = [
        [`${stockistName.toUpperCase()} — OUTLET PAYMENTS REPORT`],
        [`Period: ${dateRangeStr}`],
        [],
        ['SN', 'Payment Date', 'Outlet Name', 'Payment Method', 'Paid Amount', 'Collected By', 'Remarks']
      ];

      payments.forEach((pay, i) => {
        dataRows.push([
          i + 1,
          formatDate(pay.paymentDate || pay.createdAt, dateFormat),
          pay.distributor?.name || 'Outlet',
          pay.method || 'CASH',
          Number(pay.amount) || 0,
          pay.createdBy?.name || user?.name || '—',
          pay.remarks || ''
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Outlet Payments');

    } else if (reportType === 'EXPENSES') {
      const dataRows = [
        [`${stockistName.toUpperCase()} — OFFICE EXPENSES REPORT`],
        [`Period: ${dateRangeStr}`],
        [],
        ['SN', 'Expense Date', 'Title', 'Category', 'Paid To', 'Method', 'Amount', 'Entry By', 'Remarks']
      ];

      expenses.forEach((exp, i) => {
        dataRows.push([
          i + 1,
          formatDate(exp.expenseDate || exp.createdAt, dateFormat),
          exp.title || 'Expense',
          exp.category || 'MISC',
          exp.paidTo || '—',
          exp.paymentMethod || 'CASH',
          Number(exp.amount) || 0,
          exp.createdBy?.name || user?.name || '—',
          exp.remarks || ''
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      XLSX.utils.book_append_sheet(wb, ws, 'Office Expenses');
    }

    XLSX.writeFile(wb, `${stockistName}_${reportType}_Report_${Date.now()}.xlsx`);
  };

  return (
    <div className="space-y-5 pb-16">
      {/* 1. Top Navigation Bar / Tabs (Matching Image) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-xs ${
            activeTab === 'dashboard'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          Dashboard
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-xs ${
            activeTab === 'analytics'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
          }`}
        >
          <Clock className="h-4 w-4 text-slate-500" />
          Financial Analytics
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-xs ${
            activeTab === 'payments'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
          }`}
        >
          <CreditCard className="h-4 w-4 text-slate-500" />
          Outlet Payments
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('expenses')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-xs ${
            activeTab === 'expenses'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-4 w-4 text-slate-500" />
          Office Expenses
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payroll')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition shadow-xs ${
            activeTab === 'payroll'
              ? 'bg-[#2563eb] text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200/80 hover:bg-slate-50'
          }`}
        >
          <Wallet className="h-4 w-4 text-slate-500" />
          Payroll
        </button>
      </div>

      {/* 2. Date Filter Bar (Matching Image) */}
      <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <DatePicker
            placeholder="From Date"
            value={fromDate}
            onChange={(val) => setFromDate(val)}
            className="w-36 sm:w-44 bg-slate-50/60 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          <span className="text-xs font-medium text-slate-400">to</span>
          <DatePicker
            placeholder="To Date"
            value={toDate}
            onChange={(val) => setToDate(val)}
            className="w-36 sm:w-44 bg-slate-50/60 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => handleSetPreset('TODAY')}
            className="text-xs font-medium text-slate-600 hover:text-[#2563eb] transition"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => handleSetPreset('THIS_MONTH')}
            className="text-xs font-medium text-slate-600 hover:text-[#2563eb] transition"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => handleSetPreset('LAST_MONTH')}
            className="text-xs font-medium text-slate-600 hover:text-[#2563eb] transition"
          >
            Last Month
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center"><Spinner /></div>
      ) : (
        <>
          {activeTab === 'dashboard' && (
            <div className="space-y-5">
              {/* 3. The 5 Main Requested Metrics Cards (Matching Image) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {/* 1. SALES AMOUNT */}
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      SALES AMOUNT
                    </span>
                    <div className="bg-emerald-50 text-emerald-600 rounded-lg p-1.5 flex items-center justify-center">
                      <ArrowUpRight className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="text-xl font-extrabold text-slate-900 mt-3 truncate">
                    {formatDisplayMoney(totalSalesAmount, 2)}
                  </p>
                </div>

                {/* 2. COST OF GOODS SOLD */}
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      COST OF GOODS SOLD
                    </span>
                    <div className="bg-blue-50 text-blue-600 rounded-lg p-1.5 flex items-center justify-center">
                      <Inbox className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="text-xl font-extrabold text-slate-900 mt-3 truncate">
                    {formatDisplayMoney(totalPurchaseCostOfSoldGoods, 2)}
                  </p>
                </div>

                {/* 3. GROSS MARGIN */}
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      GROSS MARGIN
                    </span>
                    <span className="bg-[#312e81] text-indigo-100 text-[10px] font-bold px-2 py-0.5 rounded-md">
                      {grossMarginPercentage.toFixed(2)}%
                    </span>
                  </div>
                  <p className="text-xl font-extrabold text-emerald-600 mt-3 truncate">
                    {formatDisplayMoney(grossMarginAmount, 0)}
                  </p>
                </div>

                {/* 4. TOTAL EXPENSES */}
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      TOTAL EXPENSES
                    </span>
                    <div className="bg-orange-50 text-orange-500 rounded-lg p-1.5 flex items-center justify-center">
                      <Receipt className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="text-xl font-extrabold text-orange-500 mt-3 truncate">
                    {formatDisplayMoney(totalExpensesOfMonth, 0)}
                  </p>
                </div>

                {/* 5. SALARY PAID */}
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      SALARY PAID
                    </span>
                    <div className="bg-teal-50 text-teal-500 rounded-lg p-1.5 flex items-center justify-center">
                      <Users className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="text-xl font-extrabold text-teal-600 mt-3 truncate">
                    {formatDisplayMoney(totalSalaryPaidOfMonth, 0)}
                  </p>
                </div>
              </div>

              {/* 4. Middle Section (Net Profit Summary & Cash Flow) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* Dark Navy Card (NET PROFIT / LOSS SUMMARY) - 7 cols */}
                <div className="lg:col-span-7 bg-[#0d1527] text-white rounded-2xl p-6 sm:p-7 shadow-md flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-xs font-bold tracking-widest text-slate-400 uppercase">
                        NET PROFIT / LOSS SUMMARY
                      </span>
                      <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-right">
                        <span className="text-[9px] font-bold tracking-wider text-slate-400 uppercase block">
                          NET MARGIN RATE
                        </span>
                        <span className="text-sm font-extrabold text-white">
                          {netMarginPct.toFixed(2)}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 mb-8">
                      <p className="text-4xl sm:text-5xl font-black tracking-tight text-[#00dfa2]">
                        {formatDisplayMoney(netProfit, 3)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="border-t border-slate-800/80 pt-6 grid grid-cols-2 sm:grid-cols-5 gap-4">
                      <div>
                        <p className="text-xs font-medium text-slate-400">Sales Amount</p>
                        <p className="text-sm font-extrabold text-white mt-1">
                          {formatDisplayMoney(displaySummarySales, 3)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-400">Purchase Cost (COGS)</p>
                        <p className="text-sm font-extrabold text-white mt-1">
                          {formatDisplayMoney(displaySummaryCOGS, 2)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-400">Vendor Adjustments</p>
                        <p className="text-sm font-extrabold text-emerald-400 mt-1">
                          {formatDisplayMoney(totalVendorAdjustments, 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-400">Office Expenses</p>
                        <p className="text-sm font-extrabold text-orange-400 mt-1">
                          {formatDisplayMoney(totalExpensesOfMonth, 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-400">Salary Paid</p>
                        <p className="text-sm font-extrabold text-teal-400 mt-1">
                          {formatDisplayMoney(totalSalaryPaidOfMonth, 0)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Cash Flow Card (CASH FLOW OVERVIEW) - 5 cols */}
                <div className="lg:col-span-5 bg-white rounded-2xl p-6 border border-slate-100 shadow-xs flex flex-col justify-between space-y-6">
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm tracking-wider uppercase flex items-center gap-2.5">
                      <Layers className="h-4.5 w-4.5 text-[#2563eb]" />
                      CASH FLOW OVERVIEW
                    </h3>

                    <div className="mt-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-500">Payments Received:</span>
                        <span className="text-sm font-extrabold text-emerald-600">
                          {formatDisplayMoney(totalPaymentsReceived, 0)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-slate-500 leading-tight">
                          Outstanding Outlet Dues:
                        </span>
                        <span className="text-sm font-extrabold text-red-600">
                          {formatDisplayMoney(totalOutstandingDues, 3)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4">
                    <button
                      type="button"
                      onClick={() => setModal('payment')}
                      className="w-full bg-[#2563eb] hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-xs"
                    >
                      <Plus className="h-4 w-4" />
                      Record Payment
                    </button>

                    <button
                      type="button"
                      onClick={() => setModal('expense')}
                      className="w-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold py-3 px-4 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-xs"
                    >
                      <Plus className="h-4 w-4" />
                      Add Expense
                    </button>

                    <button
                      type="button"
                      onClick={() => { setAdjustmentForm({ vendorId: '', claimType: 'Discount', customClaimType: '', amount: 0, paymentMode: 'Balance Adjustment', chequeDetails: { bankName: '', number: '', issueDate: '', depositDate: '' }, remarks: '', adjustmentDate: '' }); setModal('adjustment'); }}
                      className="w-full bg-purple-600 hover:bg-purple-700 text-white font-semibold py-3 px-4 rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-xs"
                    >
                      <Plus className="h-4 w-4" />
                      Record Adjustments
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: FINANCIAL ANALYTICS & REPORTS */}
          {activeTab === 'analytics' && (
            <div className="space-y-6">
              <Card>
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-[#2563eb]" />
                    <h3 className="font-bold text-base">Financial Statement & Reports</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={reportType}
                      onChange={(e) => setReportType(e.target.value)}
                      className="w-48 text-xs h-9"
                      options={[
                        { value: 'PROFIT_LOSS', label: 'Profit & Loss Statement' },
                        { value: 'SALES', label: 'Sales Report' },
                        { value: 'PURCHASE', label: 'Purchase Report' },
                        { value: 'PAYMENTS', label: 'Outlet Payments Report' },
                        { value: 'EXPENSES', label: 'Office Expenses Report' }
                      ]}
                    />
                    <Button variant="outline" size="sm" onClick={handleExportExcel} className="h-9 text-xs">
                      <Download className="h-4 w-4 mr-1.5" /> Export Excel
                    </Button>
                  </div>
                </div>

                <div className="p-4 sm:p-6">
                  {reportType === 'PROFIT_LOSS' && (
                    <div className="space-y-6 max-w-4xl mx-auto">
                      <div className="bg-[#0d1527] text-white p-5 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div>
                          <p className="text-xs text-slate-400 uppercase font-bold tracking-wider">Net Profit / Loss</p>
                          <p className="text-3xl font-black mt-1 text-[#00dfa2]">{formatDisplayMoney(netProfit, 3)}</p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-xs text-slate-400">Net Profit Margin</p>
                          <p className="text-xl font-bold text-white">{netMarginPct.toFixed(2)}%</p>
                        </div>
                      </div>

                      <div className="border rounded-xl overflow-hidden divide-y text-sm">
                        <div className="p-4 bg-slate-50 dark:bg-slate-800/50 flex justify-between font-bold">
                          <span>Sales Amount (Unit Sales Price × Qty)</span>
                          <span className="text-emerald-600">{formatDisplayMoney(totalSalesAmount, 2)}</span>
                        </div>
                        <div className="p-4 flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Less: Purchase Amount (Cost of Sold Goods)</span>
                          <span>- {formatDisplayMoney(totalPurchaseCostOfSoldGoods, 2)}</span>
                        </div>
                        <div className="p-4 bg-indigo-50 dark:bg-indigo-900/20 flex justify-between font-bold text-indigo-700 dark:text-indigo-300">
                          <span>Gross Margin</span>
                          <span>{formatDisplayMoney(grossMarginAmount, 0)} ({grossMarginPercentage.toFixed(2)}%)</span>
                        </div>
                        <div className="p-4 flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Add: Vendor Claim Adjustments (Income)</span>
                          <span className="text-emerald-600">+ {formatDisplayMoney(totalVendorAdjustments, 0)}</span>
                        </div>
                        <div className="p-4 flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Less: Total Office Expenses</span>
                          <span className="text-rose-600">- {formatDisplayMoney(totalExpensesOfMonth, 0)}</span>
                        </div>
                        <div className="p-4 flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Less: Salary Paid for This Month</span>
                          <span className="text-teal-600">- {formatDisplayMoney(totalSalaryPaidOfMonth, 0)}</span>
                        </div>
                        <div className="p-4 bg-slate-100 dark:bg-slate-800 flex justify-between font-black text-base">
                          <span>NET PROFIT</span>
                          <span className={netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{formatDisplayMoney(netProfit, 3)}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {reportType === 'SALES' && (
                    <Table
                      columns={['Invoice #', 'Outlet Name', 'Date', 'Payment Method', 'Net Total', 'Issued By']}
                      data={invoices}
                      renderRow={(inv) => (
                        <tr key={inv._id} className="hover:bg-slate-50 text-sm">
                          <td className="table-td font-mono text-xs">{inv.invoiceNumber}</td>
                          <td className="table-td font-semibold">{inv.distributor?.name || inv.customerName || 'Outlet'}</td>
                          <td className="table-td">{formatDate(inv.saleDate || inv.createdAt, dateFormat)}</td>
                          <td className="table-td"><Badge color="blue">{inv.paymentMethod}</Badge></td>
                          <td className="table-td font-bold text-emerald-600">{formatDisplayMoney(inv.netTotal || inv.totalAmount)}</td>
                          <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{inv.staff?.name || user?.name || '—'}</td>
                        </tr>
                      )}
                    />
                  )}

                  {reportType === 'PURCHASE' && (
                    <Table
                      columns={['Purchase #', 'Vendor Name', 'Date', 'Amount', 'Entry By']}
                      data={purchases}
                      renderRow={(pur) => (
                        <tr key={pur._id} className="hover:bg-slate-50 text-sm">
                          <td className="table-td font-mono text-xs">{pur.purchaseNumber || pur.billNumber || '—'}</td>
                          <td className="table-td font-semibold">{pur.vendor?.name || 'Vendor'}</td>
                          <td className="table-td">{formatDate(pur.purchaseDate || pur.createdAt, dateFormat)}</td>
                          <td className="table-td font-bold">{formatDisplayMoney(pur.totalAmount || pur.amount)}</td>
                          <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{pur.staff?.name || user?.name || '—'}</td>
                        </tr>
                      )}
                    />
                  )}

                  {reportType === 'PAYMENTS' && (
                    <Table
                      columns={['Payment Date', 'Outlet Name', 'Payment Method', 'Paid Amount', 'Collected By']}
                      data={payments}
                      renderRow={(pay) => (
                        <tr key={pay._id} className="hover:bg-slate-50 text-sm">
                          <td className="table-td">{formatDate(pay.paymentDate || pay.createdAt, dateFormat)}</td>
                          <td className="table-td font-semibold">{pay.distributor?.name || 'Outlet'}</td>
                          <td className="table-td"><Badge color="teal">{pay.method}</Badge></td>
                          <td className="table-td font-bold text-emerald-600">{formatDisplayMoney(pay.amount)}</td>
                          <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{pay.createdBy?.name || user?.name || '—'}</td>
                        </tr>
                      )}
                    />
                  )}

                  {reportType === 'EXPENSES' && (
                    <Table
                      columns={['Expense Date', 'Title', 'Category', 'Paid To', 'Method', 'Amount', 'Entry By']}
                      data={expenses}
                      renderRow={(exp) => (
                        <tr key={exp._id} className="hover:bg-slate-50 text-sm">
                          <td className="table-td">{formatDate(exp.expenseDate || exp.createdAt, dateFormat)}</td>
                          <td className="table-td font-semibold">{exp.title}</td>
                          <td className="table-td"><Badge color="orange">{exp.category}</Badge></td>
                          <td className="table-td text-xs">{exp.paidTo || '—'}</td>
                          <td className="table-td text-xs">{exp.paymentMethod}</td>
                          <td className="table-td font-bold text-rose-600">{formatDisplayMoney(exp.amount)}</td>
                          <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{exp.createdBy?.name || user?.name || '—'}</td>
                        </tr>
                      )}
                    />
                  )}
                </div>
              </Card>
            </div>
          )}

          {/* TAB 3: OUTLET PAYMENTS MANAGER */}
          {activeTab === 'payments' && (
            <div className="space-y-6">
              <Card>
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-teal-600" />
                    <h3 className="font-bold text-base">Recorded Outlet Payments</h3>
                  </div>

                  <Button onClick={() => { setPayForm(emptyPayment); setModal('payment'); }}>
                    <Plus className="h-4 w-4 mr-1.5" /> Record Payment
                  </Button>
                </div>

                <Table
                  columns={['Payment Date', 'Outlet Name', 'Payment Method', 'Paid Amount', 'Collected By']}
                  data={payments}
                  renderRow={(pay) => (
                    <tr key={pay._id} className="hover:bg-slate-50 text-sm">
                      <td className="table-td">{formatDate(pay.paymentDate || pay.createdAt, dateFormat)}</td>
                      <td className="table-td font-semibold text-[#2563eb]">{pay.distributor?.name || 'Outlet'}</td>
                      <td className="table-td"><Badge color="teal">{pay.method}</Badge></td>
                      <td className="table-td font-bold text-emerald-600">{formatDisplayMoney(pay.amount)}</td>
                      <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{pay.createdBy?.name || user?.name || '—'}</td>
                    </tr>
                  )}
                />
              </Card>
            </div>
          )}

          {/* TAB 4: OFFICE EXPENSES MANAGER */}
          {activeTab === 'expenses' && (
            <div className="space-y-6">
              <Card>
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Receipt className="h-5 w-5 text-orange-600" />
                    <h3 className="font-bold text-base">Stockist Office Expenses</h3>
                  </div>

                  <Button onClick={() => { setEditingExpense(null); setExpenseForm(emptyExpense); setModal('expense'); }}>
                    <Plus className="h-4 w-4 mr-1.5" /> Add Office Expense
                  </Button>
                </div>

                <Table
                  columns={['Expense Date', 'Title', 'Category', 'Paid To', 'Method', 'Amount', 'Entry By', 'Actions']}
                  data={expenses}
                  renderRow={(exp) => (
                    <tr key={exp._id} className="hover:bg-slate-50 text-sm">
                      <td className="table-td">{formatDate(exp.expenseDate || exp.createdAt, dateFormat)}</td>
                      <td className="table-td font-semibold">{exp.title}</td>
                      <td className="table-td"><Badge color="orange">{exp.category}</Badge></td>
                      <td className="table-td text-xs">{exp.paidTo || '—'}</td>
                      <td className="table-td text-xs">{exp.paymentMethod}</td>
                      <td className="table-td font-bold text-rose-600">{formatDisplayMoney(exp.amount)}</td>
                      <td className="table-td text-xs font-semibold text-slate-700 dark:text-slate-300">{exp.createdBy?.name || user?.name || '—'}</td>
                      <td className="table-td">
                        <div className="flex gap-1">
                          <button
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
                            onClick={() => { setEditingExpense(exp); setExpenseForm({ ...exp }); setModal('expense'); }}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                            onClick={() => deleteExpense(exp._id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                />
              </Card>
            </div>
          )}

          {/* TAB 5: PAYROLL MANAGEMENT */}
          {activeTab === 'payroll' && (
            <div className="space-y-6">
              <PayrollManager />
            </div>
          )}
        </>
      )}

      {/* RECORD OUTLET PAYMENT MODAL */}
      <Modal open={modal === 'payment'} onClose={() => setModal(null)} title="Record Outlet Payment">
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitPayment} className="space-y-4">
          <Select
            label="Select Outlet *"
            required
            value={payForm.distributorId}
            onChange={(e) => setPayForm({ ...payForm, distributorId: e.target.value })}
            options={[
              { value: '', label: 'Select Outlet...' },
              ...outlets.map(o => ({ value: o._id, label: `${o.name} (Due: ${formatDisplayMoney(o.outstandingBalance)})` }))
            ]}
          />
          <Input
            label="Amount Received *"
            type="number"
            required
            min="1"
            value={payForm.amount}
            onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
          />
          <Select
            label="Payment Method *"
            required
            value={payForm.method}
            onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
            options={[
              { value: 'CASH', label: 'Cash' },
              { value: 'CHEQUE', label: 'Cheque' },
              { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
              { value: 'ONLINE', label: 'Online / QR' }
            ]}
          />
          <DatePicker
            label="Payment Date"
            value={payForm.paymentDate}
            onChange={(val) => setPayForm({ ...payForm, paymentDate: val })}
          />
          <Textarea
            label="Remarks"
            value={payForm.remarks}
            onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
            placeholder="Notes or reference number..."
          />
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Payment (FIFO)</Button>
          </div>
        </form>
      </Modal>

      {/* RECORD ADJUSTMENTS MODAL */}
      <Modal open={modal === 'adjustment'} onClose={() => setModal(null)} title="Record Vendor Claim Adjustments (Income)">
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitAdjustment} className="space-y-4">
          <p className="text-xs text-purple-700 bg-purple-50 p-3 rounded-xl font-medium">
            Note: These adjustments are recorded as income / claim adjustments for the stockist and reduce vendor liability.
          </p>
          <Select
            label="Choose Vendor *"
            required
            value={adjustmentForm.vendorId}
            onChange={(e) => setAdjustmentForm({ ...adjustmentForm, vendorId: e.target.value })}
            options={[{ value: '', label: 'Select Vendor...' }, ...vendors.map(v => ({ value: v._id, label: v.name }))]}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Claim Type *"
              value={adjustmentForm.claimType}
              onChange={(e) => setAdjustmentForm({ ...adjustmentForm, claimType: e.target.value })}
              options={[
                { value: 'Discount', label: 'Discount' },
                { value: 'Sales Commission', label: 'Sales Commission' },
                { value: 'Incentive', label: 'Incentive' },
                { value: 'Bonus', label: 'Bonus' },
                { value: 'Others', label: 'Others (Type Custom)' },
              ]}
            />
            {adjustmentForm.claimType === 'Others' && (
              <Input
                label="Custom Claim Type *"
                required
                placeholder="Enter custom claim type"
                value={adjustmentForm.customClaimType}
                onChange={(e) => setAdjustmentForm({ ...adjustmentForm, customClaimType: e.target.value })}
              />
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Amount *"
              type="number"
              min="0"
              required
              value={adjustmentForm.amount}
              onChange={(e) => setAdjustmentForm({ ...adjustmentForm, amount: e.target.value })}
            />
            <Select
              label="Payment Mode *"
              value={adjustmentForm.paymentMode}
              onChange={(e) => setAdjustmentForm({ ...adjustmentForm, paymentMode: e.target.value })}
              options={[
                { value: 'Balance Adjustment', label: 'Balance Adjustment' },
                { value: 'Cash', label: 'Cash' },
                { value: 'Cheque', label: 'Cheque' },
                { value: 'BankTransfer', label: 'Bank Transfer' },
              ]}
            />
          </div>

          {adjustmentForm.paymentMode === 'Cheque' && (
            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <h4 className="text-xs font-bold uppercase text-slate-500">Cheque Details</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Bank Name"
                  value={adjustmentForm.chequeDetails.bankName}
                  onChange={(e) => setAdjustmentForm({ ...adjustmentForm, chequeDetails: { ...adjustmentForm.chequeDetails, bankName: e.target.value } })}
                />
                <Input
                  label="Cheque No"
                  value={adjustmentForm.chequeDetails.number}
                  onChange={(e) => setAdjustmentForm({ ...adjustmentForm, chequeDetails: { ...adjustmentForm.chequeDetails, number: e.target.value } })}
                />
                <DatePicker
                  label="Issue Date"
                  value={adjustmentForm.chequeDetails.issueDate}
                  onChange={(val) => setAdjustmentForm({ ...adjustmentForm, chequeDetails: { ...adjustmentForm.chequeDetails, issueDate: val } })}
                />
                <DatePicker
                  label="Deposit Date"
                  value={adjustmentForm.chequeDetails.depositDate}
                  onChange={(val) => setAdjustmentForm({ ...adjustmentForm, chequeDetails: { ...adjustmentForm.chequeDetails, depositDate: val } })}
                />
              </div>
            </div>
          )}

          <DatePicker
            label="Adjustment Date"
            value={adjustmentForm.adjustmentDate}
            onChange={(val) => setAdjustmentForm({ ...adjustmentForm, adjustmentDate: val })}
          />

          <Textarea
            label="Remarks"
            placeholder="Add any remarks or notes..."
            value={adjustmentForm.remarks}
            onChange={(e) => setAdjustmentForm({ ...adjustmentForm, remarks: e.target.value })}
          />

          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Adjustment</Button>
          </div>
        </form>
      </Modal>

      {/* ADD / EDIT EXPENSE MODAL */}
      <Modal open={modal === 'expense'} onClose={() => setModal(null)} title={editingExpense ? 'Edit Expense Record' : 'Add Office Expense'}>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitExpense} className="space-y-4">
          <Input
            label="Expense Title *"
            required
            placeholder="e.g. Office Rent, Electricity Bill, Staff Lunch"
            value={expenseForm.title}
            onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Category *"
              required
              value={expenseForm.category}
              onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
              options={[
                { value: 'RENT', label: 'Rent' },
                { value: 'UTILITIES', label: 'Utilities (Electricity/Water)' },
                { value: 'SALARY', label: 'Staff Salary' },
                { value: 'FUEL', label: 'Fuel & Transport' },
                { value: 'MAINTENANCE', label: 'Maintenance' },
                { value: 'SUPPLIES', label: 'Office Supplies' },
                { value: 'MARKETING', label: 'Marketing' },
                { value: 'TAX', label: 'Tax & Fees' },
                { value: 'MISC', label: 'Miscellaneous' }
              ]}
            />
            <Input
              label="Amount (NPR) *"
              type="number"
              required
              min="0"
              value={expenseForm.amount}
              onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <DatePicker
              label="Expense Date"
              value={expenseForm.expenseDate}
              onChange={(val) => setExpenseForm({ ...expenseForm, expenseDate: val })}
            />
            <Select
              label="Payment Method"
              value={expenseForm.paymentMethod}
              onChange={(e) => setExpenseForm({ ...expenseForm, paymentMethod: e.target.value })}
              options={[
                { value: 'CASH', label: 'Cash' },
                { value: 'CHEQUE', label: 'Cheque' },
                { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                { value: 'ONLINE', label: 'Online / QR' }
              ]}
            />
          </div>
          <Input
            label="Paid To"
            placeholder="e.g. Landlord, Electricity Authority"
            value={expenseForm.paidTo}
            onChange={(e) => setExpenseForm({ ...expenseForm, paidTo: e.target.value })}
          />
          <Textarea
            label="Remarks"
            placeholder="Additional notes..."
            value={expenseForm.remarks}
            onChange={(e) => setExpenseForm({ ...expenseForm, remarks: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editingExpense ? 'Update Expense' : 'Save Expense'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
