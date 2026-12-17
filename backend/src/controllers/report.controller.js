import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { Attendance, Sale, Payroll, LocationLog, User, Company, Setting, SalesInvoice, Distributor, Vendor, Inventory, Payment } from '../models/index.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { sendExcel, sendPdf } from '../services/report.service.js';
import { rangeFromPeriod } from '../utils/dates.js';
import { audit } from '../utils/audit.js';

const oid = (id) => new mongoose.Types.ObjectId(id);

async function getBranding() {
  const s = await Setting.findOne({ scope: 'PLATFORM' }).lean();
  return {
    appName: s?.branding?.appName || 'Laxika Enterprises',
    appLogo: s?.branding?.logoUrl,
  };
}

/** GET /reports/tracking/excel?period=daily|weekly|monthly */
export const trackingExcel = asyncHandler(async (req, res) => {
  const { start, end } = rangeFromPeriod(req.query.period || 'daily');
  const match = { recordedAt: { $gte: start, $lte: end } };
  if (req.companyId) match.company = oid(req.companyId);

  const [logs, company] = await Promise.all([
    LocationLog.find(match).populate('staff', 'name position').sort('recordedAt').limit(5000).lean(),
    Company.findById(req.companyId).populate('package').lean()
  ]);


  const interval = company?.package?.trackingIntervalMinutes || 60;
  const filtered = [];
  const lastStaffTime = {};

  for (const log of logs) {
    const staffId = log.staff?._id?.toString();
    if (!staffId) continue;

    const isSpecial = ['CHECKIN', 'CHECKOUT', 'MANUAL'].includes(log.source);
    const lastTime = lastStaffTime[staffId];
    const currentTime = new Date(log.recordedAt).getTime();

    if (isSpecial || !lastTime || (currentTime - lastTime) >= (interval * 60000) - 10000) { // 10s grace
      filtered.push(log);
      lastStaffTime[staffId] = currentTime;
    }
  }

  // Sort descending for report
  filtered.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));

  audit({ req, action: 'EXPORT_TRACKING_EXCEL', entity: 'Report' });
  await sendExcel(res, {
    filename: `tracking-${req.query.period || 'daily'}-${Date.now()}`,
    sheetName: 'Tracking',
    columns: [
      { header: 'Staff', key: 'staff', width: 25 },
      { header: 'Position', key: 'position', width: 18 },
      { header: 'Location Name', key: 'address', width: 45 },
      { header: 'Accuracy (m)', key: 'accuracy', width: 12 },
      { header: 'Source', key: 'source', width: 12 },
      { header: 'Recorded At', key: 'recordedAt', width: 24 },
    ],
    rows: filtered.map((l) => ({
      staff: l.staff?.name, position: l.staff?.position,
      address: l.address || `${l.location.coordinates[1].toFixed(5)}, ${l.location.coordinates[0].toFixed(5)}`,
      accuracy: l.accuracy, source: l.source,
      recordedAt: new Date(l.recordedAt).toLocaleString(),
    })),
  });
});

/** GET /reports/attendance/excel?month=YYYY-MM&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD */
export const attendanceExcel = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.companyId) filter.company = req.companyId;

  let filename = 'attendance';

  if (req.query.fromDate && req.query.toDate) {
    filter.date = { $gte: req.query.fromDate, $lte: req.query.toDate };
    filename += `-${req.query.fromDate}-to-${req.query.toDate}`;
  } else {
    const month = req.query.month || new Date().toISOString().slice(0, 7);
    filter.date = { $regex: `^${month}` };
    filename += `-${month}`;
  }

  const records = await Attendance.find(filter).populate('staff', 'name position').sort('date').lean();

  audit({ req, action: 'EXPORT_ATTENDANCE_EXCEL', entity: 'Report' });
  await sendExcel(res, {
    filename,
    sheetName: 'Attendance',
    columns: [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Staff', key: 'staff', width: 25 },
      { header: 'Check-In', key: 'checkIn', width: 22 },
      { header: 'Check-Out', key: 'checkOut', width: 22 },
      { header: 'Late', key: 'late', width: 8 },
      { header: 'Worked (hrs)', key: 'worked', width: 12 },
      { header: 'Status', key: 'status', width: 12 },
    ],
    rows: records.map((r) => ({
      date: r.date, staff: r.staff?.name,
      checkIn: r.checkIn?.time ? new Date(r.checkIn.time).toLocaleTimeString() : '-',
      checkOut: r.checkOut?.time ? new Date(r.checkOut.time).toLocaleTimeString() : '-',
      late: r.checkIn?.isLate ? 'YES' : 'NO',
      worked: r.workedMinutes ? (r.workedMinutes / 60).toFixed(1) : '-',
      status: r.status,
    })),
  });
});

/** GET /reports/sales/excel?period= */
export const salesExcel = asyncHandler(async (req, res) => {
  const { period, startDate, endDate, staffId, customerId } = req.query;

  let start, end;
  if (startDate && endDate) {
    start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
  } else {
    const range = rangeFromPeriod(period || 'monthly');
    start = range.start;
    end = range.end;
  }

  const filter = { saleDate: { $gte: start, $lte: end } };
  if (req.companyId) filter.company = req.companyId;
  if (staffId && staffId !== 'all') filter.staff = staffId;
  if (customerId && customerId !== 'all') filter.customer = customerId;

  const [sales, company] = await Promise.all([
    Sale.find(filter).populate('staff', 'name').sort('-saleDate').limit(10000).lean(),
    Company.findById(req.companyId).lean()
  ]);

  audit({ req, action: 'EXPORT_SALES_EXCEL', entity: 'Report' });
  await sendExcel(res, {
    filename: `sales-${req.query.period || 'monthly'}-${Date.now()}`,
    sheetName: 'Sales Report',
    company,
    summaryItems: [
      { label: 'Period:', value: (period || 'monthly').toUpperCase() },
      { label: 'Filter Date:', value: startDate ? `${startDate} to ${endDate}` : 'N/A' },
      { label: 'Staff Member:', value: staffId && staffId !== 'all' ? (sales[0]?.staff?.name || 'Selected Staff') : 'All Staff' },
      { label: 'Customer:', value: customerId && customerId !== 'all' ? (sales[0]?.customerName || 'Selected Customer') : 'All Customers' },
      { label: 'Total Sales Count:', value: sales.length },
      { label: 'Total Amount:', value: sales.reduce((sum, s) => sum + s.amount, 0).toLocaleString() },
    ],
    columns: [
      { header: 'Date', key: 'date', width: 20 },
      { header: 'Staff', key: 'staff', width: 22 },
      { header: 'Product', key: 'product', width: 28 },
      { header: 'Qty', key: 'qty', width: 8 },
      { header: 'Amount', key: 'amount', width: 14 },
      { header: 'Customer', key: 'customer', width: 22 },
      { header: 'Remarks', key: 'remarks', width: 30 },
    ],
    rows: sales.map((s) => ({
      date: new Date(s.saleDate).toLocaleDateString(),
      staff: s.staff?.name, product: s.productName,
      qty: s.quantity, amount: s.amount,
      customer: s.customerName, remarks: s.remarks,
    })),
  });
});

/** GET /reports/payroll/excel?month= */
export const payrollExcel = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.companyId) filter.company = req.companyId;
  if (req.query.month) filter.month = req.query.month;

  const records = await Payroll.find(filter).populate('staff', 'name position').sort('-month').lean();

  audit({ req, action: 'EXPORT_PAYROLL_EXCEL', entity: 'Report' });
  await sendExcel(res, {
    filename: `payroll-${req.query.month || 'all'}`,
    sheetName: 'Payroll',
    columns: [
      { header: 'Month', key: 'month', width: 12 },
      { header: 'Staff', key: 'staff', width: 24 },
      { header: 'Basic', key: 'basic', width: 12 },
      { header: 'Allowance', key: 'allowance', width: 12 },
      { header: 'Deductions', key: 'deductions', width: 12 },
      { header: 'Present/Working', key: 'days', width: 16 },
      { header: 'Net Salary', key: 'net', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
    ],
    rows: records.map((p) => ({
      month: p.month, staff: p.staff?.name, basic: p.basicSalary,
      allowance: p.allowance,
      deductions: (p.deductions?.absent || 0) + (p.deductions?.tax || 0) + (p.deductions?.other || 0),
      days: `${p.presentDays}/${p.workingDays}`, net: p.netSalary, status: p.status,
    })),
  });
});

/** GET /reports/payroll/:payrollId/pdf */
export const payrollDetailPdf = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findById(req.params.payrollId)
    .populate('staff', 'name position email phone address pan profilePhoto')
    .populate('generatedBy', 'name email')
    .lean();
  if (!payroll) throw ApiError.notFound('Payroll not found');
  if (req.companyId && payroll.company?.toString() !== req.companyId.toString()) {
    throw ApiError.forbidden('Payroll outside your company');
  }

  const company = payroll.company ? await Company.findById(payroll.company).populate('package').lean() : null;
  const branding = await getBranding();
  const reportCompany = { ...company, ...branding };

  const deductions = payroll.deductions || {};
  const totalDeductions = (deductions.absent || 0) + (deductions.tax || 0) + (deductions.other || 0);
  const absentDays = Math.max(payroll.workingDays - (payroll.presentDays + (payroll.paidLeaveDays || 0)), 0);

  audit({ req, action: 'EXPORT_PAYROLL_PDF', entity: 'Report', entityId: payroll._id });
  sendPdf(res, {
    filename: `payroll-${payroll.staff?.name?.replace(/\s+/g, '-') || 'detail'}-${payroll.month}`,
    title: `Payroll Detail — ${payroll.staff?.name || 'Employee'}`,
    subtitle: `${payroll.month} · ${payroll.staff?.position || 'Staff'}`,
    company: reportCompany,
    sections: [
      {
        heading: 'Employee Details',
        lines: [
          `Staff Name: ${payroll.staff?.name || '-'}`,
          `Email: ${payroll.staff?.email || '-'}`,
          `Position: ${payroll.staff?.position || 'Staff'}`,
          `Month: ${payroll.month}`,
          `Status: ${payroll.status}`,
        ],
      },
      {
        heading: 'Pay Details',
        lines: [
          `Basic Salary: ${payroll.basicSalary?.toLocaleString() || 0}`,
          `Allowances per day: ${payroll.dailyAllowance?.toLocaleString() || 0}`,
          `Present Days: ${payroll.presentDays || 0}`,
          `Working Days: ${payroll.workingDays || 0}`,
          `Absent Days: ${absentDays}`,
          `Bonus: ${payroll.bonus?.toLocaleString() || 0}`,
        ],
      },
      {
        heading: 'Calculations & Deductions',
        lines: [
          `Total Allowances (Present Days × Allowance/day): ${payroll.allowance?.toLocaleString() || 0}`,
          `Absent Deduction: ${deductions.absent?.toLocaleString() || 0}`,
          `Tax Deduction: ${deductions.tax?.toLocaleString() || 0}`,
          `Other Deduction: ${deductions.other?.toLocaleString() || 0}`,
          `Total Deductions: ${totalDeductions.toLocaleString()}`,
        ],
      },
      {
        heading: 'Net Payable',
        lines: [
          `Net Payable Amount: ${payroll.netSalary?.toLocaleString() || 0}`,
          `Paid At: ${payroll.paidAt ? new Date(payroll.paidAt).toLocaleString() : '-'}`,
        ],
      },
      {
        heading: 'Remarks and Edits',
        lines: [
          `Current Remarks: ${payroll.remarks || '-'}`,
          ...(payroll.editHistory?.length ? payroll.editHistory.map((entry) => (
            `${new Date(entry.changedAt).toLocaleString()} — ${entry.reason || 'No reason provided'}`
          )) : ['No edit history recorded.']),
        ],
      },
    ],
  });
});

/** GET /reports/employee/:staffId/pdf — employee summary PDF */
export const employeeSummaryPdf = asyncHandler(async (req, res) => {
  const staff = await User.findById(req.params.staffId).populate('company', 'name email phone address logo package');
  if (!staff) throw ApiError.notFound('Staff not found');
  if (!['SUPER_ADMIN', 'ADMIN_EMPLOYEE'].includes(req.user.role) &&
      staff.company?._id?.toString() !== req.user.company?._id?.toString()) {
    throw ApiError.forbidden();
  }

  const month = new Date().toISOString().slice(0, 7);
  const [attendance, sales, payroll] = await Promise.all([
    Attendance.find({ staff: staff._id, date: { $regex: `^${month}` } }).lean(),
    Sale.aggregate([
      { $match: { staff: staff._id } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Payroll.findOne({ staff: staff._id }).sort('-month').lean(),
  ]);

  audit({ req, action: 'EXPORT_EMPLOYEE_PDF', entity: 'Report', entityId: staff._id });
  const branding = await getBranding();
  sendPdf(res, {
    filename: `employee-${staff.name.replace(/\s+/g, '-')}`,
    title: `Employee Summary — ${staff.name}`,
    subtitle: `${staff.position || 'Staff'} · ${staff.company?.name || 'Laxika Enterprises'}`,
    company: { ...staff.company, ...branding },
    sections: [
      {
        heading: 'Profile',
        lines: [
          `Email: ${staff.email}`, `Phone: ${staff.phone || '-'}`,
          `Address: ${staff.address || '-'}`, `PAN: ${staff.pan || '-'}`,
          `Basic Salary: ${staff.basicSalary}`, `Monthly Allowance: ${staff.allowances || 0}`,
        ],
      },
      {
        heading: `Attendance (${month})`,
        lines: [
          `Present days: ${attendance.filter((a) => ['PRESENT', 'HALF_DAY'].includes(a.status)).length}`,
          `Late days: ${attendance.filter((a) => a.checkIn?.isLate).length}`,
        ],
      },
      {
        heading: 'Sales (lifetime)',
        lines: [
          `Total sales: ${sales[0]?.count || 0}`,
          `Total amount: ${sales[0]?.total?.toLocaleString() || 0}`,
        ],
      },
      ...(payroll ? [{
        heading: `Last Payroll (${payroll.month})`,
        lines: [`Net Salary: ${payroll.netSalary.toLocaleString()}`, `Status: ${payroll.status}`],
      }] : []),
    ],
  });
});

/** GET /reports/company/:companyId/pdf — company summary PDF (super admin) */
export const companySummaryPdf = asyncHandler(async (req, res) => {
  const company = await Company.findById(req.params.companyId).populate('package').lean();
  if (!company) throw ApiError.notFound('Company not found');

  const [staffCount, salesAgg, attendanceToday] = await Promise.all([
    User.countDocuments({ company: company._id, isActive: true }),
    Sale.aggregate([
      { $match: { company: company._id } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Attendance.countDocuments({
      company: company._id,
      date: new Date().toISOString().slice(0, 10),
      'checkIn.time': { $exists: true },
    }),
  ]);

  audit({ req, action: 'EXPORT_COMPANY_PDF', entity: 'Report', entityId: company._id });
  const branding = await getBranding();
  sendPdf(res, {
    filename: `company-${company.name.replace(/\s+/g, '-')}`,
    title: `Company Summary — ${company.name}`,
    subtitle: company.address || '',
    company: { ...company, ...branding },
    sections: [
      {
        heading: 'Details',
        lines: [
          `Email: ${company.email}`, `Phone: ${company.phone || '-'}`,
          `PAN/VAT: ${company.panVat || '-'}`, `Status: ${company.status}`,
          `Package: ${company.package?.name || 'None'} (max ${company.package?.maxStaff || '-'} staff, ${company.package?.trackingIntervalMinutes || '-'} min tracking)`,
        ],
      },
      {
        heading: 'Statistics',
        lines: [
          `Active users: ${staffCount}`,
          `Checked-in today: ${attendanceToday}`,
          `Total sales: ${salesAgg[0]?.count || 0} (${salesAgg[0]?.total?.toLocaleString() || 0})`,
        ],
      },
    ],
  });
});

/** GET /reports/bulk-upload-sample */
export const bulkUploadSample = asyncHandler(async (req, res) => {
  const { type = 'TRANSACTION' } = req.query;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Sample Format');

  ws.columns = [
    { header: 'Date (YYYY-MM-DD)', key: 'date', width: 25 },
    { header: 'Type', key: 'type', width: 25 },
    { header: 'Ref / Method', key: 'ref', width: 25 },
    { header: 'Amount', key: 'amount', width: 15 },
  ];

  // Add a helper row with instructions
  if (type === 'VENDOR') {
    ws.addRow({ date: '2026-07-25', type: 'PURCHASE', ref: 'BILL-101', amount: 5000 });
    ws.addRow({ date: '2026-07-26', type: 'PAYMENT', ref: 'CASH', amount: 2000 });
    ws.addRow({ date: '', type: 'Allowed: PURCHASE, PAYMENT', ref: 'Method: CASH, CHEQUE, BANK', amount: '' });
  } else {
    ws.addRow({ date: '2026-07-30', type: 'INVOICE', ref: 'SB00001', amount: 15000 });
    ws.addRow({ date: '2026-07-31', type: 'PAYMENT', ref: 'CHEQUE-9988', amount: 5000 });
    ws.addRow({ date: '', type: 'Allowed: INVOICE, PAYMENT', ref: 'Method: CASH, CHEQUE, BANK', amount: '' });
  }

  // Styling
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }; // Primary Blue

  // Align all cells
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      if (typeof cell.value === 'number') cell.alignment.horizontal = 'right';
    });
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${type}_Upload_Template.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
});

/** GET /reports/sales-statistics */
export const getSalesStatistics = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { fromDate, toDate, vendorId } = req.query;

  const dateFilter = {};
  if (fromDate || toDate) {
    dateFilter.saleDate = {};
    if (fromDate) dateFilter.saleDate.$gte = new Date(fromDate);
    if (toDate) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      dateFilter.saleDate.$lte = end;
    }
  }

  const invoiceMatch = { company: oid(companyId), ...dateFilter };

  const [invoices, distributors, vendors, inventoryItems, payments] = await Promise.all([
    SalesInvoice.find(invoiceMatch).populate('distributor').lean(),
    Distributor.find({ company: companyId, isActive: true }).lean(),
    Vendor.find({ company: companyId, isActive: true }).lean(),
    Inventory.find({ company: companyId }).lean(),
    Payment.find({ company: companyId }).lean()
  ]);

  const totalSales = invoices.reduce((sum, inv) => sum + (inv.netTotal || 0), 0);

  const productStats = {};
  const outletPurchases = {};
  const productVendorMap = {};
  inventoryItems.forEach(item => {
    productVendorMap[item._id.toString()] = item.vendor?.toString();
  });

  invoices.forEach(inv => {
    const distId = inv.distributor?._id?.toString() || 'unknown';
    const distName = inv.distributor?.name || inv.customerName || 'Walk-in Customer';
    if (!outletPurchases[distId]) {
      outletPurchases[distId] = { name: distName, totalPurchased: 0, invoiceCount: 0 };
    }
    outletPurchases[distId].totalPurchased += (inv.netTotal || 0);
    outletPurchases[distId].invoiceCount += 1;

    inv.items.forEach(item => {
      const pName = item.productName || 'Product';
      const pId = item.product?.toString() || pName;
      const qty = item.quantity || 1;
      const amt = item.amount || (qty * item.price);
      const cost = (item.costPrice || 0) * qty;
      const margin = amt - cost;

      if (!productStats[pId]) {
        productStats[pId] = {
          id: pId,
          name: pName,
          vendorId: item.product ? productVendorMap[item.product.toString()] : null,
          qty: 0,
          amount: 0,
          margin: 0
        };
      }
      productStats[pId].qty += qty;
      productStats[pId].amount += amt;
      productStats[pId].margin += margin;
    });
  });

  const productsList = Object.values(productStats);
  const bestSellingProducts = [...productsList].sort((a, b) => b.qty - a.qty).slice(0, 10);
  const topPerformingProducts = [...productsList].sort((a, b) => b.margin - a.margin).slice(0, 10);
  const topOutlets = Object.values(outletPurchases).sort((a, b) => b.totalPurchased - a.totalPurchased).slice(0, 10);

  const paymentsByDist = {};
  payments.forEach(p => {
    const dId = p.distributor?.toString();
    if (dId) {
      paymentsByDist[dId] = (paymentsByDist[dId] || 0) + (p.amount || 0);
    }
  });

  const outletHealth = distributors.map(d => {
    const dId = d._id.toString();
    const totalPurchased = outletPurchases[dId]?.totalPurchased || 0;
    const paid = paymentsByDist[dId] || 0;
    const outstanding = d.outstandingBalance || 0;

    let healthScore = 100;
    if (totalPurchased > 0) {
      const ratio = outstanding / totalPurchased;
      healthScore = Math.max(0, 100 - (ratio * 50));
    }
    if (outstanding === 0) healthScore += 20;

    return {
      name: d.name,
      outstandingBalance: outstanding,
      totalPurchased,
      healthScore: Math.round(healthScore)
    };
  }).sort((a, b) => b.healthScore - a.healthScore).slice(0, 10);

  let vendorReport = null;
  if (vendorId) {
    const vIdStr = vendorId.toString();
    const vendorInvoices = invoices.filter(inv => {
      return inv.items.some(item => {
        const pVenId = item.product ? productVendorMap[item.product.toString()] : null;
        return pVenId === vIdStr;
      });
    });

    let vendorTotalSales = 0;
    const vendorProductStats = {};
    const vendorOutletPurchases = {};

    vendorInvoices.forEach(inv => {
      const distId = inv.distributor?._id?.toString() || 'unknown';
      const distName = inv.distributor?.name || inv.customerName || 'Walk-in';

      inv.items.forEach(item => {
        const pVenId = item.product ? productVendorMap[item.product.toString()] : null;
        if (pVenId === vIdStr) {
          const pName = item.productName || 'Product';
          const qty = item.quantity || 1;
          const amt = item.amount || (qty * item.price);
          vendorTotalSales += amt;

          if (!vendorProductStats[pName]) {
            vendorProductStats[pName] = { name: pName, qty: 0, amount: 0 };
          }
          vendorProductStats[pName].qty += qty;
          vendorProductStats[pName].amount += amt;

          if (!vendorOutletPurchases[distId]) {
            vendorOutletPurchases[distId] = { name: distName, amount: 0 };
          }
          vendorOutletPurchases[distId].amount += amt;
        }
      });
    });

    vendorReport = {
      totalSales: vendorTotalSales,
      topSellingProducts: Object.values(vendorProductStats).sort((a, b) => b.qty - a.qty).slice(0, 10),
      topBuyingOutlets: Object.values(vendorOutletPurchases).sort((a, b) => b.amount - a.amount).slice(0, 10)
    };
  }

  res.json({
    success: true,
    data: {
      totalSales,
      bestSellingProducts,
      topOutlets,
      topPerformingOutlets: outletHealth,
      topPerformingProducts,
      vendors,
      vendorReport
    }
  });
});
