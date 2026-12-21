import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { Vendor, Purchase, VendorPayment, Company, PurchaseReturn, VendorAdjustment } from '../models/index.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { getPagination, paginatedResponse } from '../utils/pagination.js';
import { audit } from '../utils/audit.js';
import { runInTransaction } from '../utils/transaction.js';

/** GET /vendors */
export const listVendors = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = { company: req.companyId, isActive: true };

  if (req.query.search) {
    filter.name = { $regex: req.query.search, $options: 'i' };
  }

  const [items, total] = await Promise.all([
    Vendor.find(filter).sort('name').skip(skip).limit(limit),
    Vendor.countDocuments(filter),
  ]);
  res.json({ success: true, data: paginatedResponse(items, total, page, limit) });
});

/** GET /vendors/:id */
export const getVendorDetails = asyncHandler(async (req, res) => {
  let vendor = await Vendor.findOne({ _id: req.params.id, company: req.companyId });
  if (!vendor) throw ApiError.notFound('Vendor not found');

  const [purchases, payments, purchaseReturns, adjustments] = await Promise.all([
    Purchase.find({ vendor: vendor._id, company: req.companyId }),
    VendorPayment.find({ vendor: vendor._id, company: req.companyId }).sort('paymentDate'),
    PurchaseReturn.find({ vendor: vendor._id, company: req.companyId, status: 'COMPLETED' }).sort('returnDate'),
    VendorAdjustment.find({ vendor: vendor._id, company: req.companyId }).sort('adjustmentDate'),
  ]);

  // Recalculate balance from history to ensure accuracy (Fixes sync issues)
  const totalPurchased = purchases.reduce((sum, p) => sum + (p.netTotal || 0), 0);
  const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const totalReturns = purchaseReturns.reduce((sum, r) => sum + (r.totalAmount || 0), 0);
  const totalAdjustments = adjustments.reduce((sum, a) => sum + (a.amount || 0), 0);
  const actualBalance = Math.max(0, totalPurchased - totalPaid - totalReturns - totalAdjustments);

  if (vendor.outstandingBalance !== actualBalance) {
    vendor.outstandingBalance = actualBalance;
    await vendor.save();
  }

  const now = new Date();

  const processedPurchases = purchases.map(p => {
    const issueDate = p.billDate || p.purchaseDate || p.createdAt;
    const ageDays = Math.max(0, Math.floor((now - new Date(issueDate)) / (1000 * 60 * 60 * 24)));
    return {
      ...p.toObject(),
      issueDate,
      ageDays
    };
  }).sort((a, b) => new Date(b.issueDate) - new Date(a.issueDate));

  const history = [
    ...purchases.map(p => {
      const issueDate = p.billDate || p.purchaseDate || p.createdAt;
      const ageDays = Math.max(0, Math.floor((now - new Date(issueDate)) / (1000 * 60 * 60 * 24)));
      return {
        id: p._id,
        type: 'PURCHASE',
        date: issueDate,
        issueDate,
        ageDays,
        amount: p.netTotal,
        ref: p.billNumber ? `Bill #${p.billNumber}` : 'Purchase',
        createdAt: p.createdAt
      };
    }),
    ...payments.map(p => ({
        id: p._id,
        type: 'PAYMENT',
        date: p.paymentDate,
        issueDate: p.paymentDate,
        amount: p.amount,
        ref: 'Payment',
        method: p.method,
        chequeDetails: p.chequeDetails,
        createdAt: p.createdAt
    })),
    ...purchaseReturns.map(r => ({
        id: r._id,
        type: 'PURCHASE_RETURN',
        date: r.returnDate,
        issueDate: r.returnDate,
        amount: r.totalAmount,
        ref: r.returnNumber,
        reason: r.reason,
        createdAt: r.createdAt
    })),
    ...adjustments.map(a => ({
        id: a._id,
        type: 'VENDOR_ADJUSTMENT',
        date: a.adjustmentDate || a.createdAt,
        issueDate: a.adjustmentDate || a.createdAt,
        amount: a.amount,
        ref: a.claimType === 'Others' ? a.customClaimType : a.claimType,
        method: a.paymentMode,
        remarks: a.remarks,
        createdAt: a.createdAt
    }))
  ].sort((a, b) => {
    const dateDiff = new Date(b.issueDate || b.date) - new Date(a.issueDate || a.date);
    if (dateDiff !== 0) return dateDiff;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  res.json({
    success: true,
    data: {
      vendor,
      purchases: processedPurchases,
      payments: payments.reverse(),
      purchaseReturns: purchaseReturns.reverse(),
      adjustments: adjustments.reverse(),
      history
    }
  });
});

/** POST /vendors */
export const createVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.create({ ...req.body, company: req.companyId });
  audit({ req, action: 'CREATE_VENDOR', entity: 'Vendor', entityId: vendor._id });
  res.status(201).json({ success: true, data: { vendor } });
});

/** PATCH /vendors/:id */
export const updateVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findOneAndUpdate(
    { _id: req.params.id, company: req.companyId },
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!vendor) throw ApiError.notFound('Vendor not found');
  audit({ req, action: 'UPDATE_VENDOR', entity: 'Vendor', entityId: vendor._id });
  res.json({ success: true, data: { vendor } });
});

/** DELETE /vendors/:id */
export const deleteVendor = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findOneAndUpdate(
    { _id: req.params.id, company: req.companyId },
    { isActive: false },
    { new: true }
  );
  if (!vendor) throw ApiError.notFound('Vendor not found');
  audit({ req, action: 'DEACTIVATE_VENDOR', entity: 'Vendor', entityId: vendor._id });
  res.json({ success: true, message: 'Vendor deactivated' });
});

/** POST /vendors/:id/generate-key */
export const generateVendorKey = asyncHandler(async (req, res) => {
  const vendor = await Vendor.findOne({ _id: req.params.id, company: req.companyId });
  if (!vendor) throw ApiError.notFound('Vendor not found');

  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+';
  let key = '';
  key += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
  key += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
  key += '0123456789'[Math.floor(Math.random() * 10)];
  key += '!@#$%^&*'[Math.floor(Math.random() * 8)];
  for (let i = 4; i < 18; i++) {
    key += chars[Math.floor(Math.random() * chars.length)];
  }
  const secretKey = key.split('').sort(() => 0.5 - Math.random()).join('');

  vendor.secretKey = secretKey;
  await vendor.save();

  audit({ req, action: 'GENERATE_VENDOR_KEY', entity: 'Vendor', entityId: vendor._id });
  res.json({ success: true, data: { secretKey } });
});

/** POST /vendor-payments */
export const recordVendorPayment = asyncHandler(async (req, res) => {
  const { vendorId, amount, method, remarks, paymentDate, chequeNumber, bankName, maturityDate } = req.body;

  const vendor = await Vendor.findOne({ _id: vendorId, company: req.companyId });
  if (!vendor) throw ApiError.notFound('Vendor not found');

  let finalDate = new Date();
  if (paymentDate) {
    const pDate = new Date(paymentDate);
    if (!isNaN(pDate.getTime())) {
        const now = new Date();
        if (pDate.toDateString() === now.toDateString()) {
          finalDate = now;
        } else {
          if (typeof paymentDate === 'string' && paymentDate.length <= 10) {
            finalDate = new Date(paymentDate + 'T12:00:00');
          } else {
            finalDate = pDate;
          }
        }
    }
  }

  const paymentData = {
    company: req.companyId,
    vendor: vendorId,
    amount: Number(amount),
    method,
    remarks,
    paymentDate: finalDate,
    createdBy: req.user._id
  };

  if (method === 'CHEQUE') {
    paymentData.chequeDetails = {
        number: chequeNumber,
        bankName: bankName,
        maturityDate: maturityDate || finalDate,
        status: 'PENDING'
    };
  }

  const payment = await runInTransaction(async (session) => {
    const [createdPayment] = await VendorPayment.create([paymentData], session ? { session } : undefined);

    const updatedVendor = await Vendor.findOneAndUpdate(
      { _id: vendorId, company: req.companyId },
      { $inc: { outstandingBalance: -Number(amount) } },
      { ...(session && { session }), new: true }
    );

    if (!updatedVendor) {
      throw ApiError.notFound('Vendor not found');
    }

    if (req.idempotencyRecord) {
      req.idempotencyRecord.status = 'COMPLETED';
      req.idempotencyRecord.responseBody = { success: true, data: { payment: createdPayment } };
      req.idempotencyRecord.responseStatus = 201;
      await req.idempotencyRecord.save(session ? { session } : undefined);
    }

    return createdPayment;
  });

  audit({ req, action: 'RECORD_VENDOR_PAYMENT', entity: 'VendorPayment', entityId: payment._id });
  res.status(201).json({ success: true, data: { payment } });
});

/** POST /vendors/:id/bulk-transactions */
export const bulkUploadLedger = asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('No file uploaded');

  const { id } = req.params;
  const vendor = await Vendor.findOne({ _id: id, company: req.companyId });
  if (!vendor) throw ApiError.notFound('Vendor not found');

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(req.file.buffer);
  const worksheet = workbook.getWorksheet(1);

  const transactions = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header

    const date = row.getCell(1).value;
    const type = String(row.getCell(2).value || '').toUpperCase();
    const ref = String(row.getCell(3).value || '');
    const amount = Number(row.getCell(4).value) || 0;

    if (amount > 0) {
      transactions.push({ date: new Date(date), type, ref, amount });
    }
  });

  let addedPurchases = 0;
  let addedPayments = 0;
  let balanceChange = 0;

  for (const t of transactions) {
    if (t.type === 'PURCHASE') {
      await Purchase.create({
        company: req.companyId,
        staff: req.user._id,
        vendor: id,
        billNumber: t.ref || `LEGACY-${Date.now()}-${addedPurchases}`,
        items: [{
          productName: 'Legacy Transaction',
          batch: 'LEGACY',
          price: t.amount,
          mrp: t.amount,
          quantity: 1,
          amount: t.amount
        }],
        totalAmount: t.amount,
        taxableAmount: t.amount,
        netTotal: t.amount,
        purchaseDate: t.date,
        remarks: 'old transaction'
      });
      balanceChange += t.amount;
      addedPurchases++;
    } else if (t.type === 'PAYMENT') {
      await VendorPayment.create({
        company: req.companyId,
        vendor: id,
        amount: t.amount,
        method: t.ref.includes('CHEQUE') ? 'CHEQUE' : (t.ref.includes('BANK') ? 'BANK_TRANSFER' : 'CASH'),
        paymentDate: t.date,
        remarks: 'old transaction',
        createdBy: req.user._id
      });
      balanceChange -= t.amount;
      addedPayments++;
    }
  }

  // Update vendor balance
  vendor.outstandingBalance += balanceChange;
  await vendor.save();

  audit({ req, action: 'BULK_UPLOAD_VENDOR_TRANSACTIONS', entity: 'Vendor', entityId: id, meta: { addedPurchases, addedPayments } });

  res.json({
    success: true,
    message: `Successfully imported ${addedPurchases} purchases and ${addedPayments} payments.`,
    data: { addedPurchases, addedPayments }
  });
});

/** DELETE /vendor-payments/:id */
export const deleteVendorPayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const payment = await VendorPayment.findOne({ _id: id, company: req.companyId });
  if (!payment) throw ApiError.notFound('Payment record not found');

  // Reverse vendor outstanding balance
  await Vendor.findByIdAndUpdate(payment.vendor, {
    $inc: { outstandingBalance: payment.amount }
  });

  await VendorPayment.findByIdAndDelete(id);

  audit({ req, action: 'DELETE_VENDOR_PAYMENT', entity: 'VendorPayment', entityId: id });
  res.json({ success: true, message: 'Payment record removed' });
});

/** PATCH /vendor-payments/:id */
export const updateVendorPayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { amount, method, remarks, paymentDate, chequeNumber, bankName, maturityDate } = req.body;

  const payment = await VendorPayment.findOne({ _id: id, company: req.companyId });
  if (!payment) throw ApiError.notFound('Payment record not found');

  const oldAmount = payment.amount;
  const newAmount = Number(amount);

  payment.amount = newAmount;
  payment.method = method || payment.method;
  payment.remarks = remarks || payment.remarks;

  if (payment.method === 'CHEQUE') {
      payment.chequeDetails = {
          ...payment.chequeDetails,
          number: chequeNumber || payment.chequeDetails?.number,
          bankName: bankName || payment.chequeDetails?.bankName,
          maturityDate: maturityDate || payment.chequeDetails?.maturityDate || payment.paymentDate
      };
  }

  if (paymentDate) {
    const pDate = new Date(paymentDate);
    const now = new Date();
    if (pDate.toDateString() === now.toDateString()) {
      payment.paymentDate = now;
    } else {
      payment.paymentDate = new Date(paymentDate + (paymentDate.includes('T') ? '' : 'T12:00:00'));
    }
  }

  await payment.save();

  // Update vendor balance (Reverse old, add new)
  if (oldAmount !== newAmount) {
    await Vendor.findByIdAndUpdate(payment.vendor, {
      $inc: { outstandingBalance: oldAmount - newAmount }
    });
  }

  audit({ req, action: 'UPDATE_VENDOR_PAYMENT', entity: 'VendorPayment', entityId: id, meta: { oldAmount, newAmount } });
  res.json({ success: true, data: { payment } });
});

/** GET /vendors/analytics */
export const vendorAnalytics = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    totalOutstanding,
    monthlyPurchases,
    monthlyPayments,
    activeCount
  ] = await Promise.all([
    Vendor.aggregate([
      { $match: { company: companyId, isActive: true } },
      { $group: { _id: null, total: { $sum: '$outstandingBalance' } } }
    ]),
    Purchase.aggregate([
      { $match: { company: companyId, createdAt: { $gte: startOfMonth }, vendor: { $ne: null } } },
      { $group: { _id: null, total: { $sum: '$netTotal' } } }
    ]),
    VendorPayment.aggregate([
      { $match: { company: companyId, paymentDate: { $gte: startOfMonth } } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]),
    Vendor.countDocuments({ company: companyId, isActive: true })
  ]);

  res.json({
    success: true,
    data: {
      totalOutstanding: totalOutstanding[0]?.total || 0,
      monthlyPurchases: monthlyPurchases[0]?.total || 0,
      monthlyPayments: monthlyPayments[0]?.total || 0,
      activeVendors: activeCount
    }
  });
});
