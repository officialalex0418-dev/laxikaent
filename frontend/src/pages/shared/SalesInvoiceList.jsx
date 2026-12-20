import { useEffect, useState, useCallback } from 'react';
import { Plus, Eye, Edit, Trash2, FileText, Search, X, Printer } from 'lucide-react';
import { api } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Pagination, EmptyState, Badge, Select, SearchableSelect, Checkbox } from '@/components/ui';
import { formatMoney, formatDateTime } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { DatePicker } from '@/components/ui';

export default function SalesInvoiceList() {
  const { user } = useAuth();
  const dateFormat = user?.company?.settings?.dateFormat || 'AD';
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);

  // Modals
  const [modal, setModal] = useState(null); // 'create' | 'view' | 'edit'
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form State (Matching Inventory Section Sales Invoice Form)
  const [invoiceDistributorId, setInvoiceDistributorId] = useState('');
  const [invoicePaymentMethod, setInvoicePaymentMethod] = useState('Cash');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [invoiceDiscountPct, setInvoiceDiscountPct] = useState(0);
  const [invoiceVatPct, setInvoiceVatPct] = useState(0);
  const [invoiceRows, setInvoiceRows] = useState([
    { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/sales-invoices', { params: { page, search: search || undefined } });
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
      const [{ data: dRes }, { data: pRes }] = await Promise.all([
        api.get('/distributors?limit=200').catch(() => ({ data: { data: { items: [] } } })),
        api.get('/sales/metadata').catch(() => ({ data: { data: { products: [] } } }))
      ]);
      setOutlets(dRes.data?.items || dRes.data || []);
      setAllProducts(pRes.data?.products || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadData();
    loadMetadata();
  }, [loadData, loadMetadata]);

  const addInvoiceRow = () => {
    setInvoiceRows([
      ...invoiceRows,
      { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }
    ]);
  };

  const updateInvoiceRow = (index, field, value) => {
    const next = [...invoiceRows];
    const current = { ...next[index], [field]: value };
    if (field === 'price' || field === 'quantity') {
      const p = field === 'price' ? Number(value) : Number(current.price);
      const q = field === 'quantity' ? Number(value) : Number(current.quantity);
      current.amount = p * q;
    }
    next[index] = current;
    setInvoiceRows(next);
  };

  const removeInvoiceRow = (index) => {
    if (invoiceRows.length === 1) return;
    setInvoiceRows(invoiceRows.filter((_, i) => i !== index));
  };

  const calculateInvoiceTotals = () => {
    const totalAmount = invoiceRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    const discount = (totalAmount * (Number(invoiceDiscountPct) || 0)) / 100;
    const taxableAmount = Math.max(0, totalAmount - discount);
    const vat = (taxableAmount * (Number(invoiceVatPct) || 0)) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  const resetForm = () => {
    setInvoiceDistributorId('');
    setInvoicePaymentMethod('Cash');
    setInvoiceNumber('');
    setInvoiceDate('');
    setInvoiceDiscountPct(0);
    setInvoiceVatPct(0);
    setInvoiceRows([
      { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }
    ]);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!invoiceDistributorId) {
      setError('Please select an outlet');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const totals = calculateInvoiceTotals();
      const payload = {
        distributor: invoiceDistributorId,
        paymentMethod: invoicePaymentMethod,
        invoiceNumber,
        invoiceDate,
        items: invoiceRows,
        discountPct: invoiceDiscountPct,
        vatPct: invoiceVatPct,
        totalAmount: totals.totalAmount,
        netTotal: totals.netTotal
      };

      if (modal === 'edit' && selectedInvoice) {
        await api.patch(`/sales-invoices/${selectedInvoice._id}`, payload);
      } else {
        await api.post('/sales-invoices', payload);
      }
      setModal(null);
      resetForm();
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate sales invoice');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, invNumber) => {
    if (!confirm(`Are you sure you want to delete invoice ${invNumber || id}?`)) return;
    try {
      await api.delete(`/sales-invoices/${id}`);
      loadData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete sales invoice');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Sales Invoices</h1>
          <p className="text-xs text-slate-500">View, create and manage sales invoices & billing records.</p>
        </div>
        <Button onClick={() => {
          resetForm();
          setModal('create');
        }}>
          <Plus className="h-4 w-4 mr-1.5" /> Create Sales Invoice
        </Button>
      </div>

      <Card>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <Input
            placeholder="Search invoice number or outlet…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="max-w-xs"
          />
        </div>

        {loading ? (
          <div className="p-8"><Spinner /></div>
        ) : data.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No Sales Invoices Found"
            subtitle="Click Create Sales Invoice to generate your first sales bill."
          />
        ) : (
          <Table
            columns={['Invoice #', 'Date & Time', 'Outlet / Customer', 'Net Amount (NPR)', 'Status', 'Actions']}
            data={data}
            renderRow={(inv) => (
              <tr
                key={inv._id}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/60 text-sm cursor-pointer"
                onClick={() => { setSelectedInvoice(inv); setModal('view'); }}
              >
                <td className="table-td font-bold text-primary-600">#{inv.invoiceNumber || inv.billNumber || inv._id.slice(-6)}</td>
                <td className="table-td text-xs text-slate-500">{formatDateTime(inv.createdAt || inv.invoiceDate, dateFormat)}</td>
                <td className="table-td font-medium">{inv.distributor?.name || inv.customerName || 'Direct Outlet'}</td>
                <td className="table-td font-bold text-slate-900 dark:text-slate-100">{formatMoney(inv.netTotal || inv.totalAmount || 0)}</td>
                <td className="table-td">
                  <Badge color={inv.paymentStatus === 'PAID' ? 'green' : (inv.paymentStatus === 'PARTIAL' ? 'amber' : 'blue')}>
                    {inv.paymentStatus || 'RECORDED'}
                  </Badge>
                </td>
                <td className="table-td" onClick={e => e.stopPropagation()}>
                  <div className="flex gap-1">
                    <button
                      title="View Invoice Detail"
                      onClick={() => { setSelectedInvoice(inv); setModal('view'); }}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      title="Edit Invoice"
                      onClick={() => {
                        setSelectedInvoice(inv);
                        setInvoiceDistributorId(inv.distributor?._id || inv.distributor || '');
                        setInvoicePaymentMethod(inv.paymentMethod || 'Cash');
                        setInvoiceNumber(inv.invoiceNumber || inv.billNumber || '');
                        setInvoiceDate(inv.invoiceDate || '');
                        setInvoiceDiscountPct(inv.discountPct || 0);
                        setInvoiceVatPct(inv.vatPct || 0);
                        setInvoiceRows(inv.items?.length ? inv.items : [{ productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }]);
                        setModal('edit');
                      }}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 rounded"
                    >
                      <Edit className="h-4 w-4" />
                    </button>
                    <button
                      title="Delete Invoice"
                      onClick={() => handleDelete(inv._id, inv.invoiceNumber)}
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
      <Modal open={modal === 'view'} onClose={() => setModal(null)} title={`Invoice Detail #${selectedInvoice?.invoiceNumber || selectedInvoice?.billNumber || ''}`}>
        {selectedInvoice && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg text-xs">
              <div>
                <p className="text-slate-400 uppercase font-bold">Outlet / Customer</p>
                <p className="font-bold text-slate-900 dark:text-white text-sm">{selectedInvoice.distributor?.name || selectedInvoice.customerName || 'Direct Outlet'}</p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold">Date & Time</p>
                <p className="font-bold text-slate-900 dark:text-white">{formatDateTime(selectedInvoice.createdAt || selectedInvoice.invoiceDate, dateFormat)}</p>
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
                  {(selectedInvoice.items || []).map((item, idx) => (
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
              <span className="text-lg text-primary-600">{formatMoney(selectedInvoice.netTotal || selectedInvoice.totalAmount || 0)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" /> Print</Button>
              <Button onClick={() => setModal(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Sales Invoice Modal (Matching Inventory Form Design 100%) */}
      <Modal open={modal === 'create' || modal === 'edit'} onClose={() => setModal(null)} title={modal === 'edit' ? 'Edit Sales Invoice' : 'Create Sales Invoice'} wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end bg-slate-50 dark:bg-slate-900/30 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner">
            <div className="space-y-1">
              <Select
                label="Outlet Name *"
                value={invoiceDistributorId}
                onChange={e => setInvoiceDistributorId(e.target.value)}
                options={[
                  { value: '', label: 'Select outlet...' },
                  ...outlets.map(o => ({ value: o._id, label: o.name }))
                ]}
                required
                className="h-11"
              />
            </div>

            <div className="space-y-1">
              <DatePicker
                label="Invoice Issue Date"
                value={invoiceDate}
                onChange={val => setInvoiceDate(val)}
                className="h-11"
                position="bottom"
              />
            </div>

            <div className="md:col-span-2 bg-white dark:bg-slate-800 p-4 rounded-xl border shadow-sm">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">Payment Method *</p>
              <div className="flex flex-wrap gap-6">
                {['Cash', 'Online/QR', 'Cheque', 'Credit'].map(method => (
                  <Checkbox
                    key={method}
                    label={method}
                    checked={invoicePaymentMethod === method}
                    onChange={() => setInvoicePaymentMethod(method)}
                    className="scale-110"
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {invoiceRows.map((row, idx) => (
              <div key={idx} className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 relative">
                <div className="flex gap-4">
                  <div className="flex-[2]">
                    {row.productId === '' && row.productName ? (
                      <div className="relative">
                        <Input
                          label="Product Name"
                          value={row.productName}
                          onChange={e => updateInvoiceRow(idx, 'productName', e.target.value)}
                          placeholder="New Product Name"
                          required
                          className="h-10 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updateInvoiceRow(idx, 'productName', '');
                            updateInvoiceRow(idx, 'productId', '');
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
                            updateInvoiceRow(idx, 'productId', newProd._id);
                            updateInvoiceRow(idx, 'productName', newProd.productName);
                          }
                          return newProd;
                        }}
                        onChange={(e) => {
                          const prod = allProducts.find(p => String(p._id) === String(e.target.value));
                          updateInvoiceRow(idx, 'productId', e.target.value);
                          updateInvoiceRow(idx, 'productName', prod?.productName || prod?.name || e.target.label || '');
                          updateInvoiceRow(idx, 'batch', prod?.batchNumber || prod?.batch || '');
                          if (prod) {
                            updateInvoiceRow(idx, 'price', prod.mrp || prod.price || 0);
                            updateInvoiceRow(idx, 'mrp', prod.mrp || 0);
                          }
                        }}
                        options={[
                          ...allProducts.map(p => ({
                            value: String(p._id),
                            label: `${p.productName || p.name}`
                          }))
                        ]}
                        required
                      />
                    )}
                  </div>
                  <div className="flex-1">
                    <Input label="Batch NO" value={row.batch} onChange={e => updateInvoiceRow(idx, 'batch', e.target.value)} placeholder="Batch" className="h-10 text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 xs:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">MRP</span>
                    <div className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg border text-sm font-semibold">
                      {formatMoney(row.mrp)}
                    </div>
                  </div>
                  <Input label="Unit Price" type="number" min="0" step="0.01" value={row.price} onChange={e => updateInvoiceRow(idx, 'price', e.target.value)} required className="h-10 text-sm" />
                  <Input label="QTY" type="number" min="1" value={row.quantity} onChange={e => updateInvoiceRow(idx, 'quantity', e.target.value)} required className="h-10 text-sm" />
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">Amount</span>
                    <div className="h-10 px-3 flex items-center bg-primary-50 dark:bg-primary-900/10 rounded-lg border border-primary-100 dark:border-primary-900/30 text-sm font-black text-primary-600">
                      {formatMoney(row.amount)}
                    </div>
                  </div>
                </div>

                {invoiceRows.length > 1 && (
                  <button type="button" onClick={() => removeInvoiceRow(idx)} className="absolute -top-2 -right-2 bg-white dark:bg-slate-800 p-1.5 rounded-full border shadow-sm text-red-500 hover:text-red-700">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-col md:flex-row justify-between items-start gap-6 border-t pt-6">
            <Button type="button" variant="outline" size="sm" onClick={addInvoiceRow} className="w-full sm:w-auto">
              + Add Product
            </Button>

            <div className="w-full md:w-80 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">Total Amount:</span>
                <span className="font-bold">{formatMoney(calculateInvoiceTotals().totalAmount)}</span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-500 font-medium shrink-0">Discount %:</span>
                <Input type="number" min="0" max="100" step="0.001" className="h-9 w-24 text-right" value={invoiceDiscountPct} onChange={e => setInvoiceDiscountPct(Number(e.target.value))} />
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">Discount:</span>
                <span className="font-semibold text-red-500">-{formatMoney(calculateInvoiceTotals().discount)}</span>
              </div>

              <div className="flex justify-between text-sm border-t border-dashed pt-2">
                <span className="text-slate-500 font-medium">Taxable Amount:</span>
                <span className="font-bold">{formatMoney(calculateInvoiceTotals().taxableAmount)}</span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-500 font-medium shrink-0">VAT %:</span>
                <Input type="number" min="0" max="100" step="0.001" className="h-9 w-24 text-right" value={invoiceVatPct} onChange={e => setInvoiceVatPct(Number(e.target.value))} />
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-slate-500 font-medium">VAT:</span>
                <span className="font-semibold text-emerald-600">+{formatMoney(calculateInvoiceTotals().vat)}</span>
              </div>

              <div className="flex justify-between border-t mt-3 pt-3">
                <span className="text-lg font-bold">Net Total:</span>
                <span className="text-lg font-extrabold text-primary-600">{formatMoney(calculateInvoiceTotals().netTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t pt-6">
            <Button type="button" variant="outline" onClick={() => setModal(null)} className="px-6">Cancel</Button>
            <Button type="submit" loading={saving} className="px-8">{modal === 'edit' ? 'Update Invoice' : 'Generate Sales Invoice'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
