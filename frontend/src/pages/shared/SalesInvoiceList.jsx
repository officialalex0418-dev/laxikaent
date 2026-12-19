import { useEffect, useState, useCallback } from 'react';
import { Plus, Eye, Edit, Trash2, FileText, ShoppingBag, Search, X, Printer, Download } from 'lucide-react';
import { api } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Pagination, EmptyState, Badge, Select, Textarea } from '@/components/ui';
import { formatMoney, formatDate, formatDateTime } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';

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
  const [products, setProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form State
  const [form, setForm] = useState({
    distributor: '',
    invoiceDate: '',
    items: [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
    discountAmount: 0,
    taxAmount: 0,
    remarks: ''
  });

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
      setProducts(pRes.data?.products || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadData();
    loadMetadata();
  }, [loadData, loadMetadata]);

  const calculateTotal = (items, discount, tax) => {
    const subtotal = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const afterDiscount = Math.max(0, subtotal - (Number(discount) || 0));
    return afterDiscount + (Number(tax) || 0);
  };

  const handleProductChange = (index, productId) => {
    const prod = products.find(p => p._id === productId);
    const updated = [...form.items];
    if (prod) {
      updated[index] = {
        productId: prod._id,
        productName: prod.name,
        batch: prod.batch || 'DEFAULT',
        price: prod.mrp || prod.price || 0,
        quantity: 1,
        amount: prod.mrp || prod.price || 0
      };
    } else {
      updated[index].productId = '';
    }
    setForm({ ...form, items: updated });
  };

  const handleItemChange = (index, field, value) => {
    const updated = [...form.items];
    const item = { ...updated[index], [field]: value };
    if (field === 'quantity' || field === 'price') {
      item.amount = (Number(item.quantity) || 0) * (Number(item.price) || 0);
    }
    updated[index] = item;
    setForm({ ...form, items: updated });
  };

  const addItemRow = () => {
    setForm({
      ...form,
      items: [...form.items, { productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }]
    });
  };

  const removeItemRow = (index) => {
    if (form.items.length <= 1) return;
    setForm({ ...form, items: form.items.filter((_, i) => i !== index) });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.distributor) {
      setError('Please select an outlet / distributor');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const netTotal = calculateTotal(form.items, form.discountAmount, form.taxAmount);
      const payload = {
        ...form,
        netTotal
      };
      if (modal === 'edit' && selectedInvoice) {
        await api.patch(`/sales-invoices/${selectedInvoice._id}`, payload);
      } else {
        await api.post('/sales-invoices', payload);
      }
      setModal(null);
      loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save sales invoice');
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
          setForm({
            distributor: '',
            invoiceDate: '',
            items: [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
            discountAmount: 0,
            taxAmount: 0,
            remarks: ''
          });
          setError('');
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
                        setForm({
                          distributor: inv.distributor?._id || inv.distributor || '',
                          invoiceDate: inv.invoiceDate || '',
                          items: inv.items?.length ? inv.items : [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
                          discountAmount: inv.discountAmount || 0,
                          taxAmount: inv.taxAmount || 0,
                          remarks: inv.remarks || ''
                        });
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

      {/* Create / Edit Modal */}
      <Modal open={modal === 'create' || modal === 'edit'} onClose={() => setModal(null)} title={modal === 'edit' ? 'Edit Sales Invoice' : 'Create Sales Invoice'}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="p-3 bg-red-50 text-red-600 rounded text-xs font-bold">{error}</div>}

          <Select
            label="Select Outlet / Distributor *"
            required
            value={form.distributor}
            onChange={e => setForm({ ...form, distributor: e.target.value })}
            options={[
              { value: '', label: '-- Choose Outlet --' },
              ...outlets.map(o => ({ value: o._id, label: o.name }))
            ]}
          />

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">Invoice Items *</label>
            {form.items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 dark:bg-slate-800 p-2 rounded-lg text-xs">
                <div className="col-span-5">
                  <select
                    className="w-full border rounded p-1.5 text-xs bg-white dark:bg-slate-900"
                    value={item.productId}
                    onChange={e => handleProductChange(idx, e.target.value)}
                  >
                    <option value="">-- Select Product --</option>
                    {products.map(p => <option key={p._id} value={p._id}>{p.name} (NPR {p.mrp || p.price})</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min="1"
                    className="w-full border rounded p-1.5 text-xs text-right"
                    placeholder="Qty"
                    value={item.quantity}
                    onChange={e => handleItemChange(idx, 'quantity', e.target.value)}
                  />
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min="0"
                    className="w-full border rounded p-1.5 text-xs text-right"
                    placeholder="Rate"
                    value={item.price}
                    onChange={e => handleItemChange(idx, 'price', e.target.value)}
                  />
                </div>
                <div className="col-span-2 font-bold text-right">
                  {formatMoney(item.amount)}
                </div>
                <div className="col-span-1 text-center">
                  <button type="button" onClick={() => removeItemRow(idx)} className="text-red-500 p-1">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={addItemRow} className="w-full mt-1">
              + Add Item
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Discount (NPR)"
              type="number"
              min="0"
              value={form.discountAmount}
              onChange={e => setForm({ ...form, discountAmount: e.target.value })}
            />
            <Input
              label="Tax Amount (NPR)"
              type="number"
              min="0"
              value={form.taxAmount}
              onChange={e => setForm({ ...form, taxAmount: e.target.value })}
            />
          </div>

          <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg flex justify-between items-center text-sm font-bold">
            <span>Net Total:</span>
            <span className="text-lg text-primary-600">{formatMoney(calculateTotal(form.items, form.discountAmount, form.taxAmount))}</span>
          </div>

          <Textarea
            label="Remarks"
            value={form.remarks}
            onChange={e => setForm({ ...form, remarks: e.target.value })}
            placeholder="Optional billing notes..."
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>{modal === 'edit' ? 'Update Invoice' : 'Generate Sales Invoice'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
