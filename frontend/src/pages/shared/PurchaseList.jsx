import { useEffect, useState, useCallback } from 'react';
import { Plus, Eye, Edit, Trash2, ShoppingBag, Search, X, Printer, FileText } from 'lucide-react';
import { api } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Pagination, EmptyState, Badge, Select, SearchableSelect, DatePicker } from '@/components/ui';
import { formatMoney, formatDateTime } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';

export default function PurchaseList() {
  const { user } = useAuth();
  const dateFormat = user?.company?.settings?.dateFormat || 'AD';
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);

  // Modals
  const [modal, setModal] = useState(null); // 'create' | 'view' | 'edit'
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Purchase Form State (Matching Inventory Purchase Entry layout)
  const [purchaseVendorId, setPurchaseVendorId] = useState('');
  const [purchaseBillNumber, setPurchaseBillNumber] = useState('');
  const [purchaseBillDate, setPurchaseBillDate] = useState('');
  const [purchaseDiscountPct, setPurchaseDiscountPct] = useState(0);
  const [purchaseVatPct, setPurchaseVatPct] = useState(0);
  const [purchaseRows, setPurchaseRows] = useState([
    { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/purchases', { params: { page, search: search || undefined } });
      setData(data.data?.items || data.data || []);
      if (data.data?.pagination) setPagination(data.data.pagination);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  const loadMetadata = useCallback(async () => {
    try {
      const [{ data: vRes }, { data: pRes }] = await Promise.all([
        api.get('/vendors?limit=200').catch(() => ({ data: { data: { items: [] } } })),
        api.get('/sales/metadata').catch(() => ({ data: { data: { products: [] } } }))
      ]);
      setVendors(vRes.data?.items || vRes.data || []);
      setAllProducts(pRes.data?.products || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadData();
    loadMetadata();
  }, [loadData, loadMetadata]);

  const addPurchaseRow = () => {
    setPurchaseRows([
      ...purchaseRows,
      { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }
    ]);
  };

  const updatePurchaseRow = (index, field, value) => {
    const next = [...purchaseRows];
    const current = { ...next[index], [field]: value };
    if (field === 'price' || field === 'quantity') {
      const p = field === 'price' ? Number(value) : Number(current.price);
      const q = field === 'quantity' ? Number(value) : Number(current.quantity);
      current.amount = p * q;
    }
    next[index] = current;
    setPurchaseRows(next);
  };

  const removePurchaseRow = (index) => {
    if (purchaseRows.length === 1) return;
    setPurchaseRows(purchaseRows.filter((_, i) => i !== index));
  };

  const calculatePurchaseTotals = () => {
    const totalAmount = purchaseRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    const discount = (totalAmount * (Number(purchaseDiscountPct) || 0)) / 100;
    const taxableAmount = Math.max(0, totalAmount - discount);
    const vat = (taxableAmount * (Number(purchaseVatPct) || 0)) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  const resetForm = () => {
    setPurchaseVendorId('');
    setPurchaseBillNumber('');
    setPurchaseBillDate('');
    setPurchaseDiscountPct(0);
    setPurchaseVatPct(0);
    setPurchaseRows([
      { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }
    ]);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!purchaseVendorId) {
      setError('Please select a vendor');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const totals = calculatePurchaseTotals();
      const payload = {
        vendorId: purchaseVendorId,
        vendor: purchaseVendorId,
        billNumber: purchaseBillNumber,
        billDate: purchaseBillDate,
        purchaseDate: purchaseBillDate,
        items: purchaseRows,
        discountPct: purchaseDiscountPct,
        vatPct: purchaseVatPct,
        totalAmount: totals.totalAmount,
        netTotal: totals.netTotal
      };

      if (modal === 'edit' && selectedPurchase) {
        await api.patch(`/purchases/${selectedPurchase._id}`, payload);
      } else {
        await api.post('/purchases', payload);
      }
      setModal(null);
      resetForm();
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record purchase entry');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, billNum) => {
    if (!confirm(`Are you sure you want to delete purchase bill ${billNum || id}?`)) return;
    try {
      await api.delete(`/purchases/${id}`);
      loadData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete purchase bill');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Purchase Entries</h1>
          <p className="text-xs text-slate-500">Record vendor purchase bills, track purchases and view detailed entries.</p>
        </div>
        <Button onClick={() => {
          resetForm();
          setModal('create');
        }}>
          <Plus className="h-4 w-4 mr-1.5" /> Record Purchase Entry
        </Button>
      </div>

      <Card>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <Input
            placeholder="Search bill number or vendor…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="max-w-xs"
          />
        </div>

        {loading ? (
          <div className="p-8"><Spinner /></div>
        ) : data.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title="No Purchase Entries Found"
            subtitle="Click Record Purchase Entry to log vendor bills."
          />
        ) : (
          <Table
            columns={['Bill #', 'Date & Time', 'Vendor', 'Net Amount (NPR)', 'Status', 'Actions']}
            data={data}
            renderRow={(pur) => (
              <tr
                key={pur._id}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/60 text-sm cursor-pointer"
                onClick={() => { setSelectedPurchase(pur); setModal('view'); }}
              >
                <td className="table-td font-bold text-red-600">#{pur.billNumber || pur._id.slice(-6)}</td>
                <td className="table-td text-xs text-slate-500">{formatDateTime(pur.createdAt || pur.purchaseDate, dateFormat)}</td>
                <td className="table-td font-medium">{pur.vendor?.name || 'Vendor'}</td>
                <td className="table-td font-bold text-slate-900 dark:text-slate-100">{formatMoney(pur.netTotal || pur.totalAmount || 0)}</td>
                <td className="table-td">
                  <Badge color="blue">RECORDED</Badge>
                </td>
                <td className="table-td" onClick={e => e.stopPropagation()}>
                  <div className="flex gap-1">
                    <button
                      title="View Bill Detail"
                      onClick={() => { setSelectedPurchase(pur); setModal('view'); }}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      title="Edit Purchase Bill"
                      onClick={() => {
                        setSelectedPurchase(pur);
                        setPurchaseVendorId(pur.vendor?._id || pur.vendor || '');
                        setPurchaseBillNumber(pur.billNumber || '');
                        setPurchaseBillDate(pur.purchaseDate || '');
                        setPurchaseDiscountPct(pur.discountPct || 0);
                        setPurchaseVatPct(pur.vatPct || 0);
                        setPurchaseRows(pur.items?.length ? pur.items : [{ productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }]);
                        setModal('edit');
                      }}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 rounded"
                    >
                      <Edit className="h-4 w-4" />
                    </button>
                    <button
                      title="Delete Purchase Bill"
                      onClick={() => handleDelete(pur._id, pur.billNumber)}
                      className="p-1.5 text-red-500 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            )}
          />
        )}
        {pagination && <Pagination pagination={pagination} onPage={setPage} />}
      </Card>

      {/* View Detail Modal */}
      <Modal open={modal === 'view'} onClose={() => setModal(null)} title={`Purchase Bill Detail #${selectedPurchase?.billNumber || ''}`}>
        {selectedPurchase && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg text-xs">
              <div>
                <p className="text-slate-400 uppercase font-bold">Vendor</p>
                <p className="font-bold text-slate-900 dark:text-white text-sm">{selectedPurchase.vendor?.name || 'Vendor'}</p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold">Date & Time</p>
                <p className="font-bold text-slate-900 dark:text-white">{formatDateTime(selectedPurchase.createdAt || selectedPurchase.purchaseDate, dateFormat)}</p>
              </div>
            </div>

            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600">
                  <tr>
                    <th className="p-2 text-left">Product</th>
                    <th className="p-2 text-center">Batch</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(selectedPurchase.items || []).map((item, idx) => (
                    <tr key={idx}>
                      <td className="p-2 font-medium">{item.productName || item.product?.name || 'Item'}</td>
                      <td className="p-2 text-center text-slate-400">{item.batch || '—'}</td>
                      <td className="p-2 text-right font-bold">{item.quantity}</td>
                      <td className="p-2 text-right">{formatMoney(item.price)}</td>
                      <td className="p-2 text-right font-bold">{formatMoney(item.amount || (item.quantity * item.price))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between items-end pt-2 border-t text-sm font-bold">
              <span>Net Total Amount:</span>
              <span className="text-lg text-red-600">{formatMoney(selectedPurchase.netTotal || selectedPurchase.totalAmount || 0)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" /> Print</Button>
              <Button onClick={() => setModal(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Record / Edit Purchase Entry Modal (Full Wide Form matching Inventory section) */}
      <Modal open={modal === 'create' || modal === 'edit'} onClose={() => setModal(null)} title={modal === 'edit' ? 'Edit Purchase Entry' : 'New Purchase Entry'} wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end bg-slate-50 dark:bg-slate-900/30 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner">
            <div className="space-y-1">
              <Select
                label="Select Vendor *"
                value={purchaseVendorId}
                onChange={e => setPurchaseVendorId(e.target.value)}
                options={[
                  { value: '', label: 'Select vendor...' },
                  ...vendors.map(v => ({ value: v._id, label: v.name }))
                ]}
                required
                className="h-11"
              />
            </div>
            {purchaseVendorId && (
              <div className="text-xs space-y-1.5 p-4 bg-white dark:bg-slate-800 rounded-xl border shadow-sm flex flex-col justify-center min-h-[68px]">
                {(() => {
                  const v = vendors.find(x => x._id === purchaseVendorId);
                  return v ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-medium">PAN / VAT</span>
                        <span className="font-bold">{v.panVat || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-medium">Phone</span>
                        <span className="font-bold">{v.phone || 'N/A'}</span>
                      </div>
                    </>
                  ) : null;
                })()}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary-500" /> Bill Details
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Input
                label="Bill NO"
                placeholder="e.g. PUR-2026-001"
                value={purchaseBillNumber}
                onChange={e => setPurchaseBillNumber(e.target.value)}
                className="h-11"
              />
              <DatePicker
                label="Bill Issue Date"
                value={purchaseBillDate}
                onChange={val => setPurchaseBillDate(val)}
                className="h-11"
                position="bottom"
              />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">Purchase Items</h3>
            {purchaseRows.map((row, idx) => (
              <div key={idx} className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 relative">
                <div className="flex gap-4">
                  <div className="flex-[2]">
                    {row.productId === '' && row.productName ? (
                      <div className="relative">
                        <Input
                          label="Product Name"
                          value={row.productName}
                          onChange={e => updatePurchaseRow(idx, 'productName', e.target.value)}
                          placeholder="New Product Name"
                          required
                          className="h-10 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updatePurchaseRow(idx, 'productName', '');
                            updatePurchaseRow(idx, 'productId', '');
                          }}
                          className="absolute -top-1 -right-1 bg-slate-100 dark:bg-slate-700 rounded-full p-1 shadow-md hover:bg-slate-200"
                          title="Reset product selection"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <SearchableSelect
                      label="Product Name"
                      className="w-full h-10 text-sm"
                      placeholder="Select product..."
                      value={row.productId}
                      selectedLabel={row.productName}
                      onAddNewProduct={async ({ productName, sku }) => {
                        const { data: res } = await api.post('/inventory', {
                          productName,
                          sku,
                          costPrice: 0,
                          sellingPrice: 0
                        });
                        const newProd = res.data?.product || res.data;
                        if (newProd) {
                          setAllProducts(prev => [...prev, newProd]);
                          updatePurchaseRow(idx, 'productId', newProd._id);
                          updatePurchaseRow(idx, 'productName', newProd.productName);
                        }
                        return newProd;
                      }}
                      onChange={(e) => {
                        const prod = allProducts.find(p => String(p._id) === String(e.target.value));
                        updatePurchaseRow(idx, 'productId', e.target.value);
                        updatePurchaseRow(idx, 'productName', prod?.productName || prod?.name || e.target.label || '');
                        if (prod) {
                          updatePurchaseRow(idx, 'price', prod.costPrice || prod.price || 0);
                          updatePurchaseRow(idx, 'mrp', prod.mrp || 0);
                          updatePurchaseRow(idx, 'batch', prod.batchNumber || prod.batch || '');
                        }
                      }}
                      options={[
                        ...allProducts.map(p => ({
                          value: String(p._id),
                          label: `${p.productName || p.name} ${p.batchNumber ? `(Batch: ${p.batchNumber})` : ''}`
                        }))
                      ]}
                      required
                    />
                    )}
                  </div>
                  <div className="flex-1">
                    <Input label="Batch NO" value={row.batch} onChange={e => updatePurchaseRow(idx, 'batch', e.target.value)} placeholder="Batch" required className="h-10" />
                  </div>
                </div>

                <div className="grid grid-cols-2 xs:grid-cols-5 gap-3">
                  <Input label="Cost Price" type="number" min="0" step="0.01" value={row.price} onChange={e => updatePurchaseRow(idx, 'price', e.target.value)} required className="h-10" />
                  <Input label="MRP" type="number" min="0" step="0.01" value={row.mrp} onChange={e => updatePurchaseRow(idx, 'mrp', e.target.value)} required className="h-10" />
                  <Input label="QTY" type="number" min="1" value={row.quantity} onChange={e => updatePurchaseRow(idx, 'quantity', e.target.value)} required className="h-10" />
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">Amount</span>
                    <div className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg border text-sm font-semibold">
                      {formatMoney(row.amount)}
                    </div>
                  </div>
                  <DatePicker label="EXP Date" value={row.expiryDate} onChange={val => updatePurchaseRow(idx, 'expiryDate', val)} className="h-10" position="bottom-right" />
                </div>

                {purchaseRows.length > 1 && (
                  <button type="button" onClick={() => removePurchaseRow(idx)} className="absolute -top-2 -right-2 bg-white dark:bg-slate-800 p-1.5 rounded-full border shadow-sm text-red-500 hover:text-red-700">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-col md:flex-row justify-between items-start gap-6 border-t pt-6">
            <Button type="button" variant="outline" size="sm" onClick={addPurchaseRow} className="w-full sm:w-auto">
              <Plus className="h-4 w-4 mr-1" /> Add Product
            </Button>

            <div className="w-full md:w-80 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">Total Amount:</span>
                <span className="font-bold">{formatMoney(calculatePurchaseTotals().totalAmount)}</span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-500 font-medium shrink-0">Discount %:</span>
                <Input type="number" min="0" max="100" step="0.001" className="h-9 w-24 text-right" value={purchaseDiscountPct} onChange={e => setPurchaseDiscountPct(Number(e.target.value))} />
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">Discount:</span>
                <span className="font-semibold text-red-500">-{formatMoney(calculatePurchaseTotals().discount)}</span>
              </div>

              <div className="flex justify-between text-sm border-t border-dashed pt-2">
                <span className="text-slate-500 font-medium">Taxable Amount:</span>
                <span className="font-bold">{formatMoney(calculatePurchaseTotals().taxableAmount)}</span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-500 font-medium shrink-0">VAT %:</span>
                <Input type="number" min="0" max="100" step="0.001" className="h-9 w-24 text-right" value={purchaseVatPct} onChange={e => setPurchaseVatPct(Number(e.target.value))} />
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">VAT:</span>
                <span className="font-semibold text-emerald-600">+{formatMoney(calculatePurchaseTotals().vat)}</span>
              </div>

              <div className="flex justify-between border-t mt-3 pt-3">
                <span className="text-lg font-bold">Net Total:</span>
                <span className="text-lg font-extrabold text-red-600">{formatMoney(calculatePurchaseTotals().netTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t pt-6">
            <Button type="button" variant="outline" onClick={() => setModal(null)} className="px-6">Cancel</Button>
            <Button type="submit" loading={saving} className="px-8">{modal === 'edit' ? 'Update Entry' : 'Record Purchase'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
