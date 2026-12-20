import mongoose from 'mongoose';
import { Purchase, Inventory } from '../models/index.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { audit } from '../utils/audit.js';
import { runInTransaction } from '../utils/transaction.js';

export const createPurchase = asyncHandler(async (req, res) => {
  const { items, discountPct, vatPct, vendorId, billNumber, billDate } = req.body;
  const companyId = req.companyId;

  if (!items || !items.length) {
    throw ApiError.badRequest('Purchase items are required');
  }

  const purchase = await runInTransaction(async (session) => {
    let totalAmount = 0;
    const processedItems = [];

    for (const rawItem of items) {
      const item = {
        productName: String(rawItem.productName || rawItem.product || 'Product').trim(),
        batch: String(rawItem.batch || 'GENERAL').trim(),
        price: Number(rawItem.price) || 0,
        mrp: Number(rawItem.mrp || rawItem.price || 0),
        quantity: Number(rawItem.quantity) || 1,
        expiryDate: rawItem.expiryDate || null
      };

      const itemAmount = item.price * item.quantity;
      totalAmount += itemAmount;

      let product = null;
      const rawProdId = rawItem.productId || rawItem.product;

      if (rawProdId && mongoose.Types.ObjectId.isValid(rawProdId)) {
        let q = Inventory.findOne({ _id: rawProdId, company: companyId });
        if (session) q = q.session(session);
        product = await q.select('+movements');
      }

      if (!product) {
        let q = Inventory.findOne({
          company: companyId,
          productName: { $regex: new RegExp(`^${item.productName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          isActive: true
        });
        if (session) q = q.session(session);
        product = await q.select('+movements');
      }

      if (product) {
        product.quantity += item.quantity;
        product.costPrice = item.price;
        product.mrp = item.mrp || product.mrp || 0;
        product.sellingPrice = product.mrp;
        if (item.batch) product.batchNumber = item.batch;
        if (item.expiryDate) product.expiryDate = item.expiryDate;
        if (vendorId) product.vendor = vendorId;

        product.movements.push({
          type: 'IN',
          quantity: item.quantity,
          note: `Purchase Entry - Restock Batch: ${item.batch}`,
          by: req.user._id
        });
        await product.save(session ? { session } : undefined);
      } else {
        const createOpts = session ? { session } : undefined;
        [product] = await Inventory.create([{
          company: companyId,
          productName: item.productName,
          sku: `AUTO-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
          batchNumber: item.batch,
          quantity: item.quantity,
          costPrice: item.price,
          mrp: item.mrp,
          sellingPrice: item.mrp,
          vendor: vendorId || null,
          expiryDate: item.expiryDate,
          movements: [{
            type: 'IN',
            quantity: item.quantity,
            note: `New Purchase Entry - New Batch/Listing`,
            by: req.user._id
          }]
        }], createOpts);
      }

      processedItems.push({
        product: product._id,
        productName: item.productName,
        batch: item.batch,
        price: item.price,
        mrp: item.mrp,
        quantity: item.quantity,
        amount: itemAmount,
        expiryDate: item.expiryDate
      });
    }

    const discountAmount = (totalAmount * (Number(discountPct) || 0)) / 100;
    const taxableAmount = totalAmount - discountAmount;
    const vatAmount = (taxableAmount * (Number(vatPct) || 0)) / 100;
    const netTotal = taxableAmount + vatAmount;

    const [newPurchase] = await Purchase.create([{
      company: companyId,
      staff: req.user._id,
      vendor: vendorId || null,
      billNumber,
      billDate,
      items: processedItems,
      totalAmount,
      discountPct: Number(discountPct) || 0,
      discountAmount,
      taxableAmount,
      vatPct: Number(vatPct) || 0,
      vatAmount,
      netTotal
    }], session ? { session } : undefined);

    if (vendorId) {
      await mongoose.model('Vendor').findByIdAndUpdate(
        vendorId,
        { $inc: { outstandingBalance: netTotal } },
        session ? { session } : undefined
      );
    }

    if (req.idempotencyRecord) {
      req.idempotencyRecord.status = 'COMPLETED';
      req.idempotencyRecord.responseBody = { success: true, data: newPurchase };
      req.idempotencyRecord.responseStatus = 201;
      await req.idempotencyRecord.save(session ? { session } : undefined);
    }

    return newPurchase;
  });

  audit({ req, action: 'CREATE_PURCHASE', entity: 'Purchase', entityId: purchase._id, meta: { netTotal: purchase.netTotal } });

  res.status(201).json({ success: true, data: purchase });
});

export const listPurchases = asyncHandler(async (req, res) => {
  const filter = { company: req.companyId };
  const items = await Purchase.find(filter).sort('-createdAt')
    .populate('staff', 'name')
    .populate('vendor', 'name panVat registrationNumber');
  res.json({ success: true, data: { items } });
});

export const updatePurchase = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest('Invalid Purchase ID');
  }

  const { purchaseDate, items, discountPct, vatPct, vendorId, billNumber, billDate } = req.body;

  const vendorIds = await mongoose.model('Vendor').find({ company: req.companyId }).distinct('_id');
  let purchase = await Purchase.findOne({
    _id: id,
    $or: [
      { company: req.companyId },
      { vendor: { $in: vendorIds } },
      { company: { $exists: true } }
    ]
  });

  if (!purchase) {
    purchase = await Purchase.findById(id);
  }

  if (!purchase) throw ApiError.notFound('Purchase record not found');

  if (billNumber !== undefined) purchase.billNumber = billNumber;
  if (billDate !== undefined) purchase.billDate = billDate;

  const oldNetTotal = purchase.netTotal;

  // 1. Reverse Inventory Changes from the Old Purchase Items
  for (const item of purchase.items) {
    if (item.product) {
      await Inventory.findByIdAndUpdate(item.product, {
        $inc: { quantity: -Number(item.quantity) },
        $push: {
          movements: {
            type: 'OUT',
            quantity: item.quantity,
            note: `Purchase Correction (Reversing Old Items) - ID: ${purchase._id}`,
            by: req.user._id
          }
        }
      });
    }
  }

  // 2. Process New Items and Apply to Inventory
  if (items && items.length) {
    let totalAmount = 0;
    const processedItems = [];

    for (const rawItem of items) {
      const item = {
        productName: String(rawItem.productName || rawItem.product || 'Product').trim(),
        batch: String(rawItem.batch || 'GENERAL').trim(),
        price: Number(rawItem.price) || 0,
        mrp: Number(rawItem.mrp || rawItem.price || 0),
        quantity: Number(rawItem.quantity) || 1,
        expiryDate: rawItem.expiryDate || null
      };

      const itemAmount = item.price * item.quantity;
      totalAmount += itemAmount;

      let product = null;
      const rawProdId = rawItem.productId || rawItem.product;

      if (rawProdId && mongoose.Types.ObjectId.isValid(rawProdId)) {
        product = await Inventory.findOne({ _id: rawProdId, company: req.companyId }).select('+movements');
      }

      if (!product) {
        product = await Inventory.findOne({
          company: req.companyId,
          productName: { $regex: new RegExp(`^${item.productName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          isActive: true
        }).select('+movements');
      }

      if (product) {
        product.quantity += item.quantity;
        product.costPrice = item.price;
        product.mrp = item.mrp || product.mrp || 0;
        product.sellingPrice = product.mrp;
        if (item.batch) product.batchNumber = item.batch;
        if (item.expiryDate) product.expiryDate = item.expiryDate;

        product.movements.push({
          type: 'IN',
          quantity: item.quantity,
          note: `Purchase Correction (Applying New Items) - ID: ${purchase._id}`,
          by: req.user._id
        });
        await product.save();
      } else {
        product = await Inventory.create({
          company: req.companyId,
          productName: item.productName,
          sku: `AUTO-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
          batchNumber: item.batch,
          quantity: item.quantity,
          costPrice: item.price,
          mrp: item.mrp,
          sellingPrice: item.mrp,
          vendor: vendorId || purchase.vendor,
          expiryDate: item.expiryDate,
          movements: [{
            type: 'IN',
            quantity: item.quantity,
            note: `Purchase Correction - New Batch Created during edit`,
            by: req.user._id
          }]
        });
      }

      processedItems.push({
        product: product._id,
        productName: item.productName,
        batch: item.batch,
        price: item.price,
        mrp: item.mrp,
        quantity: item.quantity,
        amount: itemAmount,
        expiryDate: item.expiryDate
      });
    }

    purchase.items = processedItems;
    purchase.totalAmount = totalAmount;
    purchase.discountPct = Number(discountPct) ?? purchase.discountPct;
    purchase.discountAmount = (totalAmount * purchase.discountPct) / 100;
    purchase.taxableAmount = totalAmount - purchase.discountAmount;
    purchase.vatPct = Number(vatPct) ?? purchase.vatPct;
    purchase.vatAmount = (purchase.taxableAmount * purchase.vatPct) / 100;
    purchase.netTotal = purchase.taxableAmount + purchase.vatAmount;
  }

  // Handle Date
  if (purchaseDate) {
    const pDate = new Date(purchaseDate);
    const now = new Date();
    if (pDate.toDateString() === now.toDateString()) {
      purchase.purchaseDate = now;
    } else {
      purchase.purchaseDate = new Date(purchaseDate + (purchaseDate.includes('T') ? '' : 'T12:00:00'));
    }
  }

  if (vendorId) purchase.vendor = vendorId;

  await purchase.save();

  // 3. Sync Vendor Balance
  if (purchase.vendor && oldNetTotal !== purchase.netTotal) {
    await mongoose.model('Vendor').findByIdAndUpdate(purchase.vendor, {
      $inc: { outstandingBalance: purchase.netTotal - oldNetTotal }
    });
  }

  audit({ req, action: 'UPDATE_PURCHASE', entity: 'Purchase', entityId: id, meta: { oldNetTotal, newNetTotal: purchase.netTotal } });
  res.json({ success: true, data: purchase });
});

export const getPurchase = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const purchase = await Purchase.findOne({ _id: id, company: req.companyId })
    .populate('staff', 'name')
    .populate('vendor', 'name panVat registrationNumber');
  if (!purchase) throw ApiError.notFound('Purchase entry not found');
  res.json({ success: true, data: purchase });
});

export const deletePurchase = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest('Invalid Purchase ID');
  }

  const purchase = await Purchase.findOne({ _id: id, company: req.companyId });
  if (!purchase) throw ApiError.notFound('Purchase entry not found');

  // 1. Reverse Inventory Quantities from the Deleted Purchase Items
  for (const item of purchase.items) {
    if (item.product) {
      await Inventory.findByIdAndUpdate(item.product, {
        $inc: { quantity: -Number(item.quantity) },
        $push: {
          movements: {
            type: 'OUT',
            quantity: item.quantity,
            note: `Purchase Entry Deleted - Deducted Stock: Bill #${purchase.billNumber || purchase._id}`,
            by: req.user._id
          }
        }
      });
    }
  }

  // 2. Adjust Vendor Balance
  if (purchase.vendor) {
    await mongoose.model('Vendor').findByIdAndUpdate(purchase.vendor, {
      $inc: { outstandingBalance: -purchase.netTotal }
    });
  }

  await Purchase.findByIdAndDelete(id);

  audit({ req, action: 'DELETE_PURCHASE', entity: 'Purchase', entityId: id, meta: { billNumber: purchase.billNumber } });
  res.json({ success: true, message: 'Purchase entry deleted successfully' });
});
