import { useEffect, useState, useCallback } from 'react';
import { Plus, Eye, Edit, Trash2, ShoppingBag, Search, X, Printer, Download } from 'lucide-react';
import { api } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Pagination, EmptyState, Badge, Select, Textarea } from '@/components/ui';
import { formatMoney, formatDate, formatDateTime } from '@/lib/utils';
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
  const [products, setProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form State
  const [form, setForm] = useState({
    vendor: '',
    billNumber: '',
    purchaseDate: '',
    items: [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
    discountAmount: 0,
    taxAmount: 0,
    remarks: ''
  });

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
    if (!form.vendor) {
      setError('Please select a vendor');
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
      if (modal === 'edit' && selectedPurchase) {
        await api.patch(`/purchases/${selectedPurchase._id}`, payload);
      } else {
        await api.post('/purchases', payload);
      }
      setModal(null);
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
          setForm({
            vendor: '',
            billNumber: '',
            purchaseDate: '',
            items: [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
            discountAmount: 0,
            taxAmount: 0,
            remarks: ''
          });
          setError('');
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
                        setForm({
                          vendor: pur.vendor?._id || pur.vendor || '',
                          billNumber: pur.billNumber || '',
                          purchaseDate: pur.purchaseDate || '',
                          items: pur.items?.length ? pur.items : [{ productId: '', productName: '', batch: '', price: 0, quantity: 1, amount: 0 }],
                          discountAmount: pur.discountAmount || 0,
                          taxAmount: pur.taxAmount || 0,
                          remarks: pur.remarks || ''
                        });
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

      {/* Create / Edit Modal */}
      <Modal open={modal === 'create' || modal === 'edit'} onClose={() => setModal(null)} title={modal === 'edit' ? 'Edit Purchase Entry' : 'Record Purchase Entry'}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="p-3 bg-red-50 text-red-600 rounded text-xs font-bold">{error}</div>}

          <Select
            label="Select Vendor *"
            required
            value={form.vendor}
            onChange={e => setForm({ ...form, vendor: e.target.value })}
            options={[
              { value: '', label: '-- Choose Vendor --' },
              ...vendors.map(v => ({ value: v._id, label: v.name }))
            ]}
          />

          <Input
            label="Bill Number *"
            required
            placeholder="e.g. PUR-8890"
            value={form.billNumber}
            onChange={e => setForm({ ...form, billNumber: e.target.value })}
          />

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">Purchase Items *</label>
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

          <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg flex justify-between items-center text-sm font-bold">
            <span>Net Purchase Total:</span>
            <span className="text-lg text-red-600">{formatMoney(calculateTotal(form.items, form.discountAmount, form.taxAmount))}</span>
          </div>

          <Textarea
            label="Remarks"
            value={form.remarks}
            onChange={e => setForm({ ...form, remarks: e.target.value })}
            placeholder="Optional notes regarding this purchase entry..."
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>{modal === 'edit' ? 'Update Entry' : 'Record Purchase'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
