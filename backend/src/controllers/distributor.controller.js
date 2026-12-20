import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { Distributor, Invoice, Payment, SalesInvoice, Cheque, Company, Stockist, Inventory, Vendor, SalesReturn } from '../models/index.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { getPagination, paginatedResponse } from '../utils/pagination.js';
import { audit } from '../utils/audit.js';
import { adToBs, getBsMonthRange } from '../utils/nepaliDate.js';
import { runInTransaction } from '../utils/transaction.js';
import { emails } from '../services/email.service.js';
import { generateOutletLedgerPDFBuffer } from '../services/report.service.js';

const getNotFoundMsg = (req) => (req.user?.role === 'STOCKIST' ? 'Outlet not found' : 'Distributor not found');
const getDeactivatedMsg = (req) => (req.user?.role === 'STOCKIST' ? 'Outlet deactivated' : 'Distributor deactivated');

/** GET /distributors */
export const listDistributors = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = { company: req.companyId, isActive: true };

  if (req.query.search) {
    filter.name = { $regex: req.query.search, $options: 'i' };
  }

  const [items, total] = await Promise.all([
    Distributor.find(filter).sort('name').skip(skip).limit(limit),
    Distributor.countDocuments(filter),
  ]);
  res.json({ success: true, data: paginatedResponse(items, total, page, limit) });
});

/** GET /distributors/:id - includes aging and transaction history */
export const getDistributorDetails = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOne({ _id: req.params.id, company: req.companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));

  const [invoices, payments, salesReturns] = await Promise.all([
    SalesInvoice.find({ distributor: distributor._id, company: req.companyId }).sort('saleDate'),
    Payment.find({ distributor: distributor._id, company: req.companyId }).sort('paymentDate'),
    SalesReturn.find({ distributor: distributor._id, company: req.companyId, status: 'COMPLETED' }).sort('returnDate'),
  ]);

  // Recalculate and ensure accurate outstanding balance (Total Invoiced - Total Paid - Total Sales Returns)
  const totalInvoiced = invoices.reduce((sum, i) => sum + (i.netTotal || 0), 0);
  const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const totalReturns = salesReturns.reduce((sum, r) => sum + (r.totalAmount || 0), 0);
  const calculatedOutstanding = Math.max(0, totalInvoiced - totalPaid - totalReturns);

  if (distributor.outstandingBalance !== calculatedOutstanding) {
    distributor.outstandingBalance = calculatedOutstanding;
    await distributor.save();
  }

  // Aging calculation using FIFO matching on-the-fly (factoring in payments and returns)
  let totalCreditsReceived = totalPaid + totalReturns;
  const now = new Date();

  const aging = [];
  const processedInvoices = invoices.map(inv => {
    const isPaidImmediately = inv.paymentMethod && inv.paymentMethod.toUpperCase() !== 'CREDIT';

    let dueForThis = 0;
    let paidForThis = 0;

    if (isPaidImmediately) {
      paidForThis = inv.netTotal;
      dueForThis = 0;
    } else {
      dueForThis = Math.max(0, inv.netTotal - totalCreditsReceived);
      paidForThis = inv.netTotal - dueForThis;

      // Reduce the pool of available credits (payments + returns)
      totalCreditsReceived = Math.max(0, totalCreditsReceived - inv.netTotal);
    }

    const days = Math.floor((now - new Date(inv.saleDate)) / (1000 * 60 * 60 * 24));

    if (dueForThis > 0) {
      aging.push({
        invoiceNumber: inv.invoiceNumber,
        amount: dueForThis,
        date: inv.saleDate,
        ageDays: days
      });
    }

    return {
      ...inv.toObject(),
      amountPaid: paidForThis,
      balanceDue: dueForThis
    };
  });

  const history = [
    ...invoices.map(i => ({ id: i._id, type: 'INVOICE', date: i.saleDate, amount: i.netTotal, ref: i.invoiceNumber, createdAt: i.createdAt })),
    ...payments.map(p => ({ id: p._id, type: 'PAYMENT', date: p.paymentDate, amount: p.amount, ref: p.method, createdAt: p.createdAt })),
    ...salesReturns.map(r => ({ id: r._id, type: 'SALES_RETURN', date: r.returnDate, amount: r.totalAmount, ref: r.returnNumber, reason: r.reason, createdAt: r.createdAt }))
  ].sort((a, b) => {
    const dateDiff = new Date(b.date) - new Date(a.date);
    if (dateDiff !== 0) return dateDiff;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  res.json({
    success: true,
    data: {
      distributor,
      invoices: processedInvoices.reverse(),
      payments: payments.reverse(),
      salesReturns: salesReturns.reverse(),
      aging,
      history
    }
  });
});

/** POST /distributors */
export const createDistributor = asyncHandler(async (req, res) => {
  const distributor = await Distributor.create({ ...req.body, company: req.companyId });
  audit({ req, action: 'CREATE_DISTRIBUTOR', entity: 'Distributor', entityId: distributor._id });

  // Send Welcome to Laxika Enterprises Family email to outlet if email is provided
  if (distributor.email) {
    Company.findById(req.companyId).select('name').lean().then((comp) => {
      emails.outletCreated(distributor.email, {
        outletName: distributor.name,
        contactPerson: distributor.contactPerson,
        phone: distributor.phone,
        companyName: comp?.name || 'Laxika Enterprises'
      }).catch(err => console.error('Failed to send outlet welcome email:', err.message));
    }).catch(() => {});
  }

  res.status(201).json({ success: true, data: { distributor } });
});

/** PATCH /distributors/:id */
export const updateDistributor = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOneAndUpdate(
    { _id: req.params.id, company: req.companyId },
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));
  audit({ req, action: 'UPDATE_DISTRIBUTOR', entity: 'Distributor', entityId: distributor._id });
  res.json({ success: true, data: { distributor } });
});

/** DELETE /distributors/:id */
export const deleteDistributor = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOneAndUpdate(
    { _id: req.params.id, company: req.companyId },
    { isActive: false },
    { new: true }
  );
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));
  audit({ req, action: 'DEACTIVATE_DISTRIBUTOR', entity: 'Distributor', entityId: distributor._id });
  res.json({ success: true, message: getDeactivatedMsg(req) });
});

/** DELETE /distributors/:id/hard */
export const hardDeleteDistributor = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOne({ _id: req.params.id, company: req.companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));

  const distributorId = distributor._id;
  await Promise.all([
    Invoice.deleteMany({ distributor: distributorId }),
    Payment.deleteMany({ distributor: distributorId }),
    Distributor.findByIdAndDelete(distributorId),
  ]);

  audit({ req, action: 'HARD_DELETE_DISTRIBUTOR', entity: 'Distributor', entityId: distributor._id });
  res.json({ success: true, message: 'Distributor and all associated invoices/payments permanently deleted' });
});

/** GET /distributors/:id/ledger */
export const getLedger = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const [invoices, payments, salesReturns] = await Promise.all([
    SalesInvoice.find({ distributor: id, company: req.companyId }).sort('saleDate'),
    Payment.find({ distributor: id, company: req.companyId }).sort('paymentDate'),
    SalesReturn.find({ distributor: id, company: req.companyId, status: 'COMPLETED' }).sort('returnDate'),
  ]);

  // Combine and sort by date for ledger
  const ledger = [
    ...invoices.map(i => ({ type: 'INVOICE', date: i.saleDate, amount: i.netTotal, ref: i.invoiceNumber, id: i._id })),
    ...payments.map(p => ({ type: 'PAYMENT', date: p.paymentDate, amount: p.amount, ref: p.method, id: p._id })),
    ...salesReturns.map(r => ({ type: 'SALES_RETURN', date: r.returnDate, amount: r.totalAmount, ref: r.returnNumber, id: r._id }))
  ].sort((a, b) => new Date(a.date) - new Date(b.date));

  let balance = 0;
  const entries = ledger.map(item => {
    if (item.type === 'INVOICE') balance += item.amount;
    else if (item.type === 'PAYMENT') balance -= item.amount;
    else if (item.type === 'SALES_RETURN') balance -= item.amount;
    return { ...item, runningBalance: balance };
  });

  res.json({ success: true, data: { entries, finalBalance: balance } });
});

/** POST /invoices */
export const createInvoice = asyncHandler(async (req, res) => {
  const { distributorId, items, dueDate, remarks, saleDate, invoiceDate } = req.body;
  const companyId = req.companyId;

  let finalSaleDate = new Date();
  const dateInput = saleDate || invoiceDate;
  if (dateInput) {
    const sDate = new Date(dateInput);
    if (!isNaN(sDate.getTime())) {
      const now = new Date();
      if (sDate.toDateString() === now.toDateString()) {
        finalSaleDate = now;
      } else {
        if (typeof dateInput === 'string' && dateInput.length <= 10) {
          finalSaleDate = new Date(dateInput + 'T12:00:00');
        } else {
          finalSaleDate = sDate;
        }
      }
    }
  }

  const distributor = await Distributor.findOne({ _id: distributorId, company: companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));

  const invoice = await runInTransaction(async (session) => {
    let totalAmount = 0;
    const processedItems = [];

    for (const item of items) {
      const amt = (Number(item.rate) || Number(item.price) || 0) * (Number(item.quantity) || 0);
      totalAmount += amt;

      // Deduct stock for each item using findOneAndUpdate to prevent race conditions and ensure atomicity
      let query = Inventory.findOne({ productName: item.productName, company: companyId });
      if (session) query = query.session(session);
      const product = await query.select('+movements');

      if (product) {
        if (product.quantity < Number(item.quantity)) {
          throw ApiError.badRequest(`Insufficient stock for ${product.productName}. Available: ${product.quantity}`);
        }

        product.quantity -= Number(item.quantity);
        product.movements.push({
          type: 'OUT',
          quantity: item.quantity,
          note: `Invoice Entry (${req.user?.role === 'STOCKIST' ? 'Outlet' : 'Distributor'})`,
          by: req.user._id
        });
        await product.save(session ? { session } : undefined);
      }

      processedItems.push({
        product: product ? product._id : null,
        productName: item.productName,
        price: Number(item.rate) || Number(item.price) || 0,
        quantity: Number(item.quantity),
        amount: amt
      });
    }

    // Simple tax calculation for demo (13% VAT)
    const vatAmount = totalAmount * 0.13;
    const netTotal = totalAmount + vatAmount;

    // SBXXXXX format logic - We do this inside the transaction to avoid gaps/duplicates
    let invoiceQuery = SalesInvoice.findOne({ company: companyId, invoiceNumber: /^SB/ }).sort('-createdAt');
    if (session) invoiceQuery = invoiceQuery.session(session);
    const lastInvoice = await invoiceQuery;
    let nextNum = 1;
    if (lastInvoice) {
      const match = lastInvoice.invoiceNumber.match(/SB(\d+)/);
      if (match) nextNum = parseInt(match[1]) + 1;
    }
    const invoiceNumber = `SB${String(nextNum).padStart(5, '0')}`;

    const [createdInvoice] = await SalesInvoice.create([{
      company: companyId,
      staff: req.user._id,
      invoiceNumber,
      distributor: distributorId,
      items: processedItems,
      totalAmount,
      taxableAmount: totalAmount,
      vatPct: 13,
      vatAmount,
      netTotal,
      paymentMethod: 'Credit',
      saleDate: finalSaleDate,
      dueDate,
      remarks
    }], session ? { session } : undefined);

    // Update distributor outstanding
    const updatedDistributor = await Distributor.findOneAndUpdate(
      { _id: distributorId, company: companyId },
      { $inc: { outstandingBalance: netTotal } },
      { ...(session && { session }), new: true }
    );

    if (!updatedDistributor) {
       throw ApiError.notFound(getNotFoundMsg(req));
    }

    if (req.idempotencyRecord) {
      req.idempotencyRecord.status = 'COMPLETED';
      req.idempotencyRecord.responseBody = { success: true, data: { invoice: createdInvoice } };
      req.idempotencyRecord.responseStatus = 201;
      await req.idempotencyRecord.save(session ? { session } : undefined);
    }

    return createdInvoice;
  });

  audit({ req, action: 'CREATE_SALES_INVOICE', entity: 'SalesInvoice', entityId: invoice._id, company: companyId });
  res.status(201).json({ success: true, data: { invoice } });
});

/** POST /payments - Does not affect invoice objects directly */
export const recordPayment = asyncHandler(async (req, res) => {
  const { distributorId, amount, method, remarks, paymentDate } = req.body;

  const distributor = await Distributor.findOne({ _id: distributorId, company: req.companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));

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

  const payment = await runInTransaction(async (session) => {
    const [createdPayment] = await Payment.create([{
      company: req.companyId,
      distributor: distributorId,
      amount: Number(amount),
      method,
      remarks,
      paymentDate: finalDate,
      createdBy: req.user._id
    }], session ? { session } : undefined);

    // Update distributor outstanding balance
    const updatedDistributor = await Distributor.findOneAndUpdate(
      { _id: distributorId, company: req.companyId },
      { $inc: { outstandingBalance: -Number(amount) } },
      { ...(session && { session }), new: true }
    );

    if (!updatedDistributor) {
      throw ApiError.notFound(getNotFoundMsg(req));
    }

    if (req.idempotencyRecord) {
      req.idempotencyRecord.status = 'COMPLETED';
      req.idempotencyRecord.responseBody = { success: true, data: { payment: createdPayment } };
      req.idempotencyRecord.responseStatus = 201;
      await req.idempotencyRecord.save(session ? { session } : undefined);
    }

    return createdPayment;
  });

  audit({ req, action: 'RECORD_PAYMENT', entity: 'Payment', entityId: payment._id, company: req.companyId });
  res.status(201).json({ success: true, data: { payment } });
});

/** POST /distributors/:id/bulk-transactions */
export const bulkUploadTransactions = asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('No file uploaded');

  const { id } = req.params;
  const distributor = await Distributor.findOne({ _id: id, company: req.companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));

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

  let addedInvoices = 0;
  let addedPayments = 0;
  let balanceChange = 0;

  for (const t of transactions) {
    if (t.type === 'INVOICE') {
      await SalesInvoice.create({
        company: req.companyId,
        staff: req.user._id,
        invoiceNumber: t.ref || `LEGACY-${Date.now()}-${addedInvoices}`,
        distributor: id,
        items: [{
          productName: 'Legacy Transaction',
          price: t.amount,
          quantity: 1,
          amount: t.amount
        }],
        totalAmount: t.amount,
        taxableAmount: t.amount,
        netTotal: t.amount,
        paymentMethod: 'Credit',
        saleDate: t.date,
        remarks: 'old transaction'
      });
      balanceChange += t.amount;
      addedInvoices++;
    } else if (t.type === 'PAYMENT') {
      await Payment.create({
        company: req.companyId,
        distributor: id,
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

  // Update distributor balance
  distributor.outstandingBalance += balanceChange;
  await distributor.save();

  audit({ req, action: 'BULK_UPLOAD_DISTRIBUTOR_TRANSACTIONS', entity: 'Distributor', entityId: id, meta: { addedInvoices, addedPayments } });

  res.json({
    success: true,
    message: `Successfully imported ${addedInvoices} invoices and ${addedPayments} payments.`,
    data: { addedInvoices, addedPayments }
  });
});

/** GET /payments - List payments with date range filtering for reports */
export const listPayments = asyncHandler(async (req, res) => {
  const filter = { company: req.companyId };

  if (req.query.distributorId) filter.distributor = req.query.distributorId;

  if (req.query.fromDate || req.query.toDate) {
    filter.paymentDate = {};
    if (req.query.fromDate) filter.paymentDate.$gte = new Date(req.query.fromDate + 'T00:00:00');
    if (req.query.toDate) filter.paymentDate.$lte = new Date(req.query.toDate + 'T23:59:59.999');
  }

  const items = await Payment.find(filter)
    .populate('distributor', 'name phone address')
    .populate('createdBy', 'name email role designation')
    .sort('-paymentDate')
    .limit(Number(req.query.limit) || 10000);

  res.json({ success: true, data: { items } });
});

/** PATCH /payments/:id */
export const updatePayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { amount, method, remarks, paymentDate } = req.body;

  const payment = await Payment.findOne({ _id: id, company: req.companyId });
  if (!payment) throw ApiError.notFound('Payment record not found');

  const oldAmount = payment.amount;
  const newAmount = amount !== undefined ? Number(amount) : oldAmount;
  const diff = newAmount - oldAmount;

  if (amount !== undefined) payment.amount = newAmount;
  if (method !== undefined) payment.method = method;
  if (remarks !== undefined) payment.remarks = remarks;
  if (paymentDate !== undefined) payment.paymentDate = paymentDate;

  await payment.save();

  if (diff !== 0) {
    await Distributor.findByIdAndUpdate(payment.distributor, {
      $inc: { outstandingBalance: -diff }
    });
  }

  audit({ req, action: 'UPDATE_PAYMENT', entity: 'Payment', entityId: id });
  res.json({ success: true, data: payment });
});

/** DELETE /payments/:id */
export const deletePayment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const payment = await Payment.findOne({ _id: id, company: req.companyId });
  if (!payment) throw ApiError.notFound('Payment record not found');

  // Reverse distributor outstanding balance
  await Distributor.findByIdAndUpdate(payment.distributor, {
    $inc: { outstandingBalance: payment.amount }
  });

  await Payment.findByIdAndDelete(id);

  audit({ req, action: 'DELETE_PAYMENT', entity: 'Payment', entityId: id, meta: { amount: payment.amount } });
  res.json({ success: true, message: 'Payment record removed' });
});

/** GET /distributors/analytics */
export const distributorAnalytics = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  let company = await Company.findById(companyId).select('settings').lean();
  if (!company) {
    company = await Stockist.findById(companyId).select('settings').lean();
  }
  const now = new Date();

  let startOfMonth, endOfMonth;

  if (company?.settings?.dateFormat === 'BS') {
    const currentBs = adToBs(now);
    const range = getBsMonthRange(`${currentBs.year}-${String(currentBs.month).padStart(2, '0')}`);
    startOfMonth = range.start;
    endOfMonth = range.end;
  } else {
    startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  }

  const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const [
    totalOutstanding,
    monthlySales,
    monthlyPayments,
    activeCount,
    paymentCheques,
    directCheques,
    allDistributorsWithBalance
  ] = await Promise.all([
    Distributor.aggregate([
      { $match: { company: companyId, isActive: true } },
      { $group: { _id: null, total: { $sum: '$outstandingBalance' } } }
    ]),
    SalesInvoice.aggregate([
      { $match: { company: companyId, saleDate: { $gte: startOfMonth, $lte: endOfMonth }, distributor: { $ne: null } } },
      { $group: { _id: null, total: { $sum: '$netTotal' } } }
    ]),
    Payment.aggregate([
      { $match: { company: companyId, paymentDate: { $gte: startOfMonth, $lte: endOfMonth } } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]),
    Distributor.countDocuments({ company: companyId, isActive: true }),
    Payment.countDocuments({
      company: companyId,
      method: 'CHEQUE',
      'chequeDetails.depositDate': { $lte: threeDaysFromNow, $gte: now },
      'chequeDetails.status': 'PENDING'
    }),
    Cheque.countDocuments({
      company: companyId,
      status: { $ne: 'CASHED' }
    }),
    Distributor.find({ company: companyId, outstandingBalance: { $gt: 0 } }).select('_id')
  ]);

  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

  // Calculate Overdue Outstanding (Aged > 90 days)
  let overdueOutstanding = 0;

  if (allDistributorsWithBalance.length > 0) {
    const distributorIds = allDistributorsWithBalance.map(d => d._id);

    const [allInvoices, allPaymentsAgg] = await Promise.all([
      SalesInvoice.find({ distributor: { $in: distributorIds }, company: companyId })
        .select('distributor netTotal saleDate')
        .sort('saleDate')
        .lean(),
      Payment.aggregate([
        { $match: { distributor: { $in: distributorIds }, company: companyId } },
        { $group: { _id: '$distributor', totalPaid: { $sum: '$amount' } } }
      ])
    ]);

    const paymentsByDist = {};
    allPaymentsAgg.forEach(p => {
      paymentsByDist[p._id.toString()] = p.totalPaid;
    });

    const invoicesByDist = {};
    allInvoices.forEach(inv => {
      const dId = inv.distributor.toString();
      if (!invoicesByDist[dId]) invoicesByDist[dId] = [];
      invoicesByDist[dId].push(inv);
    });

    for (const dist of allDistributorsWithBalance) {
      const dId = dist._id.toString();
      const invoices = invoicesByDist[dId] || [];
      let totalPaid = paymentsByDist[dId] || 0;

      for (const inv of invoices) {
        const unpaidAmount = Math.max(0, inv.netTotal - totalPaid);
        totalPaid = Math.max(0, totalPaid - inv.netTotal);

        if (unpaidAmount > 0 && new Date(inv.saleDate) < ninetyDaysAgo) {
          overdueOutstanding += unpaidAmount;
        }
      }
    }
  }

  res.json({
    success: true,
    data: {
      totalOutstanding: totalOutstanding[0]?.total || 0,
      monthlySales: monthlySales[0]?.total || 0,
      monthlyPayments: monthlyPayments[0]?.total || 0,
      activeDistributors: activeCount,
      upcomingCheques: (paymentCheques || 0) + (directCheques || 0),
      overdueOutstanding
    }
  });
});

/** POST /distributors/link */
export const linkStockist = asyncHandler(async (req, res) => {
  const { distributorId, secretKey } = req.body;
  if (!distributorId || !secretKey) {
    throw ApiError.badRequest('Distributor ID and secret code are required');
  }

  const distributor = await Distributor.findOne({ _id: distributorId, company: req.companyId });
  if (!distributor) throw ApiError.notFound('Distributor not found');

  const vendor = await Vendor.findOne({ secretKey });
  if (!vendor) {
    throw ApiError.badRequest('Invalid secret code. Please verify the key with the stockist.');
  }

  distributor.linkedVendor = vendor._id;
  distributor.isLinked = true;
  await distributor.save();

  vendor.linkedCompany = req.companyId;
  vendor.isLinked = true;
  await vendor.save();

  audit({ req, action: 'LINK_STOCKIST', entity: 'Distributor', entityId: distributor._id });
  res.json({ success: true, message: 'Stockist linked successfully' });
});

/** GET /distributors/:id/stock-report */
export const getStockReport = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOne({ _id: req.params.id, company: req.companyId }).populate('linkedVendor');
  if (!distributor) throw ApiError.notFound('Distributor not found');
  if (!distributor.linkedVendor || !distributor.linkedVendor.isLinked) {
    throw ApiError.badRequest('This outlet is not linked to any stockist vendor');
  }

  const vendor = distributor.linkedVendor;
  const inventoryItems = await Inventory.find({ company: vendor.company }).lean();

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Stock Report');

  sheet.columns = [
    { header: 'SN', key: 'sn', width: 6 },
    { header: 'Product Name', key: 'name', width: 30 },
    { header: 'SKU / Batch', key: 'sku', width: 15 },
    { header: 'Category', key: 'category', width: 15 },
    { header: 'Stock Quantity', key: 'qty', width: 15 },
    { header: 'Selling Price (NPR)', key: 'price', width: 20 },
  ];

  inventoryItems.forEach((item, index) => {
    sheet.addRow({
      sn: index + 1,
      name: item.name || item.productName,
      sku: item.sku || item.batch || '—',
      category: item.category || 'General',
      qty: item.quantity || item.stock || 0,
      price: item.sellingPrice || item.price || 0,
    });
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=Stock_Report_${vendor.name.replace(/\s+/g, '_')}.xlsx`);

  await workbook.xlsx.write(res);
  res.end();
});

/** Helper to build chronological ledger transactions & summary for an outlet */
export async function getOutletLedgerDataset(companyId, distributorId, startDate, endDate) {
  const [invoices, payments, returns] = await Promise.all([
    Invoice.find({ company: companyId, distributor: distributorId }).lean(),
    Payment.find({ company: companyId, distributor: distributorId }).lean(),
    SalesReturn ? SalesReturn.find({ company: companyId, distributor: distributorId }).lean() : [],
  ]);

  const raw = [];
  invoices.forEach(i => {
    raw.push({
      rawDate: new Date(i.createdAt || i.date),
      date: new Date(i.createdAt || i.date).toLocaleDateString(),
      type: 'INVOICE',
      ref: `Bill #${i.invoiceNumber}`,
      debit: i.totalAmount || 0,
      credit: 0
    });
  });

  payments.forEach(p => {
    raw.push({
      rawDate: new Date(p.paymentDate || p.createdAt),
      date: new Date(p.paymentDate || p.createdAt).toLocaleDateString(),
      type: 'PAYMENT',
      ref: `Payment #${p.receiptNumber || 'REC'} (${p.paymentMethod || 'CASH'})`,
      debit: 0,
      credit: p.amount || 0
    });
  });

  returns.forEach(r => {
    raw.push({
      rawDate: new Date(r.createdAt || r.returnDate),
      date: new Date(r.createdAt || r.returnDate).toLocaleDateString(),
      type: 'RETURN',
      ref: `Return #${r.returnNumber || 'RET'}`,
      debit: 0,
      credit: r.totalAmount || r.amount || 0
    });
  });

  // Sort by date ascending
  raw.sort((a, b) => a.rawDate - b.rawDate);

  let runningBalance = 0;
  let totalInvoices = 0;
  let totalPayments = 0;
  let totalReturns = 0;

  const transactions = [];

  for (const item of raw) {
    runningBalance += (item.debit - item.credit);
    totalInvoices += item.debit;
    if (item.type === 'PAYMENT') totalPayments += item.credit;
    if (item.type === 'RETURN') totalReturns += item.credit;

    if ((!startDate || item.rawDate >= startDate) && (!endDate || item.rawDate <= endDate)) {
      transactions.push({
        ...item,
        runningBalance
      });
    }
  }

  return {
    transactions,
    summary: {
      totalInvoices,
      totalPayments,
      totalReturns,
      closingBalance: runningBalance
    }
  };
}

/** POST /distributors/:id/send-ledger - Email Monthly Ledger PDF to Outlet */
export const sendOutletLedgerEmail = asyncHandler(async (req, res) => {
  const distributor = await Distributor.findOne({ _id: req.params.id, company: req.companyId });
  if (!distributor) throw ApiError.notFound(getNotFoundMsg(req));
  if (!distributor.email) throw ApiError.badRequest('Outlet has no email address configured');

  const company = await Company.findById(req.companyId).lean();

  let start = req.query.startDate ? new Date(req.query.startDate) : new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  let end = req.query.endDate ? new Date(req.query.endDate) : new Date(new Date().getFullYear(), new Date().getMonth(), 0, 23, 59, 59);

  const ledgerData = await getOutletLedgerDataset(req.companyId, distributor._id, start, end);

  const monthYearStr = start.toLocaleString('default', { month: 'long', year: 'numeric' });

  const pdfBuffer = await generateOutletLedgerPDFBuffer({
    companyName: company?.name || 'Laxika Enterprises',
    outletName: distributor.name,
    dateRange: `${start.toLocaleDateString()} to ${end.toLocaleDateString()}`,
    transactions: ledgerData.transactions,
    summary: ledgerData.summary
  });

  await emails.monthlyLedger(distributor.email, {
    outletName: distributor.name,
    monthYear: monthYearStr,
    companyName: company?.name || 'Laxika Enterprises',
    pdfBuffer
  });

  audit({ req, action: 'SEND_OUTLET_LEDGER_EMAIL', entity: 'Distributor', entityId: distributor._id });
  res.json({ success: true, message: `Monthly ledger statement PDF emailed successfully to ${distributor.email}` });
});
