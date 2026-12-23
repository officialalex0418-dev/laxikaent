import { useEffect, useState, useCallback } from 'react';
import { Plus, Pencil, Trash2, PackagePlus, AlertTriangle, FileUp, Download, X, MoreVertical, ToggleLeft, ToggleRight, ShoppingCart, FileText } from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Card, Button, Input, Select, SearchableSelect, Modal, Table, Badge, Spinner, Pagination, EmptyState, Textarea, Checkbox, DatePicker } from '@/components/ui';
import { formatMoney, formatDate, cn } from '@/lib/utils';
import { Boxes } from 'lucide-react';

const emptyForm = {
  productName: '', sku: '', category: '', costPrice: 0, sellingPrice: 0,
  vendor: '', reorderLevel: 10, vatPct: 0, batchNumber: '', expiryDate: '',
  description: '', customFields: {}
};

export default function InventoryPage() {
  const { user, setUser } = useAuth();
  const [data, setData] = useState(null);
  const [allProducts, setAllProducts] = useState([]);
  const isStockist = user?.role === 'STOCKIST' || window.location.pathname.startsWith('/stockist');
  const entitySingular = isStockist ? 'Outlet' : 'Distributor';

  const [vendors, setVendors] = useState([]);
  const [distributors, setDistributors] = useState([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [expirySoon, setExpirySoon] = useState(false);
  const [expiredOnly, setExpiredOnly] = useState(false);
  const [modal, setModal] = useState(null); // 'form' | 'stock' | 'bulk' | 'vendor' | 'purchase' | 'invoice' | 'quickProduct'
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);

  // Purchase Entry State
  const [purchaseRows, setPurchaseRows] = useState([
    { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }
  ]);
  const [quickProductRowIndex, setQuickProductRowIndex] = useState(null);
  const [purchaseVendorId, setPurchaseVendorId] = useState('');
  const [purchaseBillNumber, setPurchaseBillNumber] = useState('');
  const [purchaseBillDate, setPurchaseBillDate] = useState('');
  const [purchaseDiscountPct, setPurchaseDiscountPct] = useState(0);
  const [purchaseVatPct, setPurchaseVatPct] = useState(0);

  // Invoice Entry State
  const [invoiceRows, setInvoiceRows] = useState([
    { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }
  ]);
  const [invoiceDistributorId, setInvoiceDistributorId] = useState('');
  const [invoiceBillDate, setInvoiceBillDate] = useState('');
  const [invoiceDiscountPct, setInvoiceDiscountPct] = useState(0);
  const [invoiceVatPct, setInvoiceVatPct] = useState(0);
  const [invoicePaymentMethod, setInvoicePaymentMethod] = useState('');

  // New Product Modal State (Table-like as requested)
  const [productRows, setProductRows] = useState([
    { productName: '', productId: '', sku: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }
  ]);
  const [quickProductSource, setQuickProductSource] = useState(null); // 'purchase' | 'form'
  const [customFieldKey, setCustomFieldKey] = useState('');
  const [customFieldValue, setCustomFieldKeyVal] = useState('');
  const [stockForm, setStockForm] = useState({ type: 'IN', quantity: 1, note: '' });
  const [saving, setSaving] = useState(false);
  const [updatingSync, setUpdatingSync] = useState(false);
  const [error, setError] = useState('');
  const [featureBlocked, setFeatureBlocked] = useState(false);

  const inventorySync = user?.company?.settings?.inventorySync || false;
  const dateFormat = user?.company?.settings?.dateFormat || 'AD';

  const toggleInventorySync = async () => {
    setUpdatingSync(true);
    setError('');
    try {
      const nextSync = !inventorySync;
      // We send the entire settings object to ensure other settings are preserved
      const currentSettings = user.company?.settings || {};
      const { data } = await api.patch('/companies/me', {
        settings: { ...currentSettings, inventorySync: nextSync }
      });
      setUser({ ...user, company: data.data.company });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to toggle sales sync');
    } finally {
      setUpdatingSync(false);
    }
  };

  const addPurchaseRow = () => {
    setPurchaseRows([...purchaseRows, { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }]);
  };

  const updatePurchaseRow = (index, field, value) => {
    const next = [...purchaseRows];
    next[index][field] = value;
    if (field === 'price' || field === 'quantity') {
      next[index].amount = (Number(next[index].price) || 0) * (Number(next[index].quantity) || 0);
    }
    setPurchaseRows(next);
  };

  const removePurchaseRow = (index) => {
    if (purchaseRows.length === 1) return;
    setPurchaseRows(purchaseRows.filter((_, i) => i !== index));
  };

  const calculatePurchaseTotals = () => {
    const totalAmount = purchaseRows.reduce((sum, row) => sum + row.amount, 0);
    const discount = (totalAmount * purchaseDiscountPct) / 100;
    const taxableAmount = totalAmount - discount;
    const vat = (taxableAmount * purchaseVatPct) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  const submitPurchase = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await api.post('/purchases', {
        items: purchaseRows,
        vendorId: purchaseVendorId,
        billNumber: purchaseBillNumber,
        billDate: purchaseBillDate,
        discountPct: purchaseDiscountPct,
        vatPct: purchaseVatPct
      });
      setModal(null);
      setPurchaseRows([{ productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }]);
      setPurchaseVendorId('');
      setPurchaseBillNumber('');
      setPurchaseBillDate('');
      load();
      loadAllProducts();
    } catch (err) {
      setError(err.response?.data?.message || 'Purchase entry failed');
    } finally { setSaving(false); }
  };

  const addInvoiceRow = () => {
    setInvoiceRows([...invoiceRows, { productName: '', productId: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0 }]);
  };

  const updateInvoiceRow = (index, field, value) => {
    const next = [...invoiceRows];
    next[index][field] = value;
    if (field === 'price' || field === 'quantity') {
      next[index].amount = (Number(next[index].price) || 0) * (Number(next[index].quantity) || 0);
    }
    setInvoiceRows(next);
  };

  const removeInvoiceRow = (index) => {
    if (invoiceRows.length === 1) return;
    setInvoiceRows(invoiceRows.filter((_, i) => i !== index));
  };

  const calculateInvoiceTotals = () => {
    const totalAmount = invoiceRows.reduce((sum, row) => sum + row.amount, 0);
    const discount = (totalAmount * invoiceDiscountPct) / 100;
    const taxableAmount = totalAmount - discount;
    const vat = (taxableAmount * invoiceVatPct) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  const submitInvoice = async (e) => {
    e.preventDefault();
    if (!invoicePaymentMethod) { setError('Please select a payment method'); return; }
    setSaving(true); setError('');
    try {
      await api.post('/sales-invoices', {
        items: invoiceRows,
        discountPct: invoiceDiscountPct,
        vatPct: invoiceVatPct,
        paymentMethod: invoicePaymentMethod,
        distributorId: invoiceDistributorId,
        invoiceDate: invoiceBillDate,
        saleDate: invoiceBillDate
      });
      setModal(null);
      setInvoiceRows([{ productName: '', productId: '', batch: '', price: 0, quantity: 1, amount: 0 }]);
      setInvoiceDistributorId('');
      setInvoiceBillDate('');
      setInvoicePaymentMethod('');
      load();
      loadAllProducts();
    } catch (err) {
      setError(err.response?.data?.message || 'Invoice entry failed');
    } finally { setSaving(false); }
  };

  const addProductRow = () => {
    setProductRows([...productRows, { productName: '', productId: '', sku: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }]);
  };

  const updateProductRow = (index, field, value) => {
    const next = [...productRows];
    next[index][field] = value;
    if (field === 'price' || field === 'quantity') {
      next[index].amount = (Number(next[index].price) || 0) * (Number(next[index].quantity) || 0);
    }
    setProductRows(next);
  };

  const removeProductRow = (index) => {
    if (productRows.length === 1) return;
    setProductRows(productRows.filter((_, i) => i !== index));
  };

  const submitProductsTable = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      if (editing) {
        // Single update case
        const row = productRows[0];
        await api.patch(`/inventory/${editing._id}`, {
          productName: row.productName,
          sku: row.sku,
          costPrice: Number(row.price),
          mrp: Number(row.mrp),
          quantity: Number(row.quantity),
          batchNumber: row.batch,
          expiryDate: row.expiryDate
        });
      } else {
        // Bulk creation case
        const productsToCreate = productRows.map(r => ({
          productName: r.productName,
          sku: r.sku || `AUTO-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
          costPrice: Number(r.price),
          mrp: Number(r.mrp),
          sellingPrice: Number(r.mrp), // Default selling price to MRP
          quantity: Number(r.quantity),
          batchNumber: r.batch,
          expiryDate: r.expiryDate
        }));
        await api.post('/inventory/bulk-upload', { products: productsToCreate });
      }

      setModal(null);
      setEditing(null);
      setProductRows([{ productName: '', sku: '', batch: '', price: 0, mrp: 0, quantity: 1, amount: 0, expiryDate: '' }]);
      load();
      loadAllProducts();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save products');
    } finally { setSaving(false); }
  };

  // Bulk upload state
  const [bulkData, setBulkData] = useState([]);
  const [bulkResults, setBulkResults] = useState(null);

  // Download Report State
  const [downloadFilterType, setDownloadFilterType] = useState('ALL');
  const [downloadVendorId, setDownloadVendorId] = useState('');

  const handleDownloadInventoryReport = async () => {
    if (downloadFilterType === 'VENDOR' && !downloadVendorId) {
      setError('Please select a vendor');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data: resData } = await api.get('/inventory', { params: { limit: 10000 } });
      let items = resData.data.items || [];

      let vendorName = 'All Vendors';
      if (downloadFilterType === 'VENDOR') {
        const selectedVendor = vendors.find(v => v._id === downloadVendorId);
        vendorName = selectedVendor?.name || 'Selected Vendor';
        items = items.filter(item => {
          const vId = typeof item.vendor === 'object' ? item.vendor?._id : item.vendor;
          return vId === downloadVendorId;
        });
      }

      const now = new Date();
      const dateStr = now.toLocaleDateString();
      const timeStr = now.toLocaleTimeString();

      const wsData = [
        ['Inventory Report'],
        [`Generated On: ${dateStr} ${timeStr}`],
        [`Vendor: ${vendorName}`],
        [],
        ['S.N', 'Product Name', 'Quantity', 'Cost Price', 'Total Cost Amount', 'Total Value']
      ];

      items.forEach((item, index) => {
        const qty = Number(item.quantity) || 0;
        const costPrice = Number(item.costPrice) || 0;
        const totalCostAmount = costPrice * qty;
        const sellingPrice = Number(item.mrp || item.sellingPrice || costPrice) || 0;
        const totalValue = sellingPrice * qty;

        wsData.push([
          index + 1,
          item.productName,
          qty,
          costPrice,
          totalCostAmount,
          totalValue
        ]);
      });

      const totalCostSum = items.reduce((sum, item) => sum + ((Number(item.costPrice) || 0) * (Number(item.quantity) || 0)), 0);
      const totalValuationSum = items.reduce((sum, item) => sum + ((Number(item.mrp || item.sellingPrice || item.costPrice) || 0) * (Number(item.quantity) || 0)), 0);
      wsData.push([]);
      wsData.push(['Total', '', '', '', totalCostSum, totalValuationSum]);

      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
      XLSX.writeFile(wb, `Inventory_Report_${downloadFilterType === 'VENDOR' ? vendorName.replace(/\s+/g, '_') : 'All'}_${Date.now()}.xlsx`);

      setModal(null);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to download inventory report');
    } finally {
      setSaving(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/inventory', {
        params: {
          page,
          search: search || undefined,
          lowStock: lowOnly || undefined,
          expirySoon: expirySoon || undefined,
          expired: expiredOnly || undefined
        }
      });
      setData(data.data);
    } catch (err) {
      if (err.response?.status === 403) setFeatureBlocked(true);
    }
  }, [page, search, lowOnly, expirySoon, expiredOnly]);

  const loadVendors = useCallback(async () => {
    try {
      const { data } = await api.get('/vendors?limit=100');
      setVendors(data.data.items);
    } catch {}
  }, []);

  const loadDistributors = useCallback(async () => {
    try {
      const { data } = await api.get('/distributors?limit=100');
      setDistributors(data.data.items);
    } catch {}
  }, []);

  const loadAllProducts = useCallback(async () => {
    try {
      const { data } = await api.get('/sales/metadata');
      setAllProducts(data.data.products);
    } catch {}
  }, []);

  useEffect(() => { load(); loadVendors(); loadDistributors(); loadAllProducts(); }, [load, loadVendors, loadDistributors, loadAllProducts]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const body = { ...form };
      if (editing) await api.patch(`/inventory/${editing._id}`, body);
      else await api.post('/inventory', body);
      setModal(null); setEditing(null); setForm(emptyForm); load(); loadAllProducts();
    } catch (err) {
      setError(err.response?.data?.message || 'Operation failed');
    } finally { setSaving(false); }
  };

  const handleBulkFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);
      setBulkData(data);
    };
    reader.readAsBinaryString(file);
  };

  const confirmBulkUpload = async () => {
    setSaving(true);
    try {
      const { data } = await api.post('/inventory/bulk-upload', { products: bulkData });
      setBulkResults(data.data);
      load();
    } catch (err) {
      setError('Bulk upload failed');
    } finally { setSaving(false); }
  };

  const downloadTemplate = () => {
    const ws = XLSX.utils.json_to_sheet([
      { 'S.N': 1, 'Product Name': 'Sample Product', 'Batch': 'BATCH-001', 'QTY': 10, 'Cost Price': 100, 'MPR': 150, 'Expirey': 'Jun-26' }
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Products");
    XLSX.writeFile(wb, "inventory_template.xlsx");
  };

  const addCustomField = () => {
    if (!customFieldKey) return;
    setForm({ ...form, customFields: { ...form.customFields, [customFieldKey]: customFieldValue } });
    setCustomFieldKey(''); setCustomFieldKeyVal('');
  };

  const removeCustomField = (key) => {
    const next = { ...form.customFields };
    delete next[key];
    setForm({ ...form, customFields: next });
  };

  if (featureBlocked) return <Card><EmptyState icon={Boxes} title="Inventory locked" subtitle="Upgrade to unlock inventory management." /></Card>;
  if (!data) return <Spinner />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">Inventory</h1>
          {data.lowStockCount > 0 && <Badge color="red">{data.lowStockCount} Low Stock</Badge>}
          {data.nearExpiryCount > 0 && <Badge color="yellow">{data.nearExpiryCount} Near Expiry</Badge>}
          {data.expiredCount > 0 && <Badge color="red">{data.expiredCount} Expired</Badge>}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            variant="outline"
            onClick={toggleInventorySync}
            loading={updatingSync}
            className={cn(
              "justify-start sm:justify-center",
              inventorySync ? 'border-emerald-500 text-emerald-600' : 'text-slate-400'
            )}
          >
            {inventorySync ? <ToggleRight className="h-5 w-5 mr-2" /> : <ToggleLeft className="h-5 w-5 mr-2" />}
            <span className="truncate">Sales {inventorySync ? 'ON' : 'OFF'}</span>
          </Button>
          <Button variant="outline" className="justify-start sm:justify-center" onClick={() => setModal('invoice')}>
            <FileText className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Invoice</span>
          </Button>
          <Button variant="outline" className="justify-start sm:justify-center" onClick={() => setModal('purchase')}>
            <ShoppingCart className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Purchase</span>
          </Button>
          <Button variant="outline" className="justify-start sm:justify-center" onClick={() => setModal('bulk')}>
            <FileUp className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Bulk</span>
          </Button>
          <Button variant="outline" className="justify-start sm:justify-center" onClick={() => setModal('download')}>
            <Download className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Download</span>
          </Button>
          <Button className="col-span-2 sm:col-auto" onClick={() => {
            setEditing(null);
            setProductRows([{ productName: '', sku: '', batch: '', price: 0, quantity: 1, amount: 0, expiryDate: '' }]);
            setModal('form');
          }}><Plus className="h-4 w-4 mr-2 shrink-0" /> Add Product</Button>
        </div>
      </div>

      <Card>
        <div className="flex flex-col gap-4 border-b border-slate-200 p-4 dark:border-slate-800 lg:flex-row lg:items-center">
          <Input placeholder="Search SKU or Name…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="w-full lg:max-w-xs" />
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={lowOnly} onChange={(e) => { setLowOnly(e.target.checked); setPage(1); }} />
              Low stock
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={expirySoon} onChange={(e) => { setExpirySoon(e.target.checked); setPage(1); }} />
              Expiring
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={expiredOnly} onChange={(e) => { setExpiredOnly(e.target.checked); setPage(1); }} />
              Expired
            </label>
          </div>
        </div>
        <Table
          columns={['S.N', 'Code', 'Name', 'Batch', 'Cost Price', 'MRP', 'Quantity', 'Expiry Date', 'Actions']}
          data={data.items}
          renderRow={(p, idx) => (
            <tr key={p._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
              <td className="table-td text-slate-500">
                {idx + 1 + ((data.pagination?.page || 1) - 1) * (data.pagination?.limit || 10)}
              </td>
              <td className="table-td font-mono text-xs font-bold text-slate-700 dark:text-slate-300">{p.sku || '—'}</td>
              <td className="table-td font-semibold">{p.productName}</td>
              <td className="table-td">{p.batchNumber || '-'}</td>
              <td className="table-td">{formatMoney(p.costPrice)}</td>
              <td className="table-td">{formatMoney(p.mrp || 0)}</td>
              <td className="table-td">
                <Badge color={p.isLowStock ? 'red' : 'green'}>{p.quantity}</Badge>
              </td>
              <td className="table-td text-xs">
                {p.expiryDate ? (
                  <div className="flex flex-col gap-1">
                    <span className={cn(
                      p.isExpired ? "text-red-600 font-bold" : p.isNearExpiry ? "text-amber-600 font-bold" : ""
                    )}>
                      {formatDate(p.expiryDate, dateFormat)}
                    </span>
                    {p.isExpired && <Badge color="red">Expired</Badge>}
                    {p.isNearExpiry && !p.isExpired && <Badge color="yellow">Expiring Soon</Badge>}
                  </div>
                ) : '-'}
              </td>
              <td className="table-td">
                <div className="flex gap-1">
                  <Button title="Edit Product" variant="ghost" size="sm" onClick={() => {
                    setEditing(p);
                    setProductRows([{
                      productName: p.productName,
                      sku: p.sku,
                      batch: p.batchNumber || '',
                      price: p.costPrice,
                      mrp: p.mrp || 0,
                      quantity: p.quantity,
                      amount: p.costPrice * p.quantity,
                      expiryDate: p.expiryDate ? p.expiryDate.slice(0, 10) : ''
                    }]);
                    setModal('form');
                  }}><Pencil className="h-4 w-4" /></Button>
                </div>
              </td>
            </tr>
          )}
          mobileRender={(p, idx) => (
            <div key={p._id} className="p-4 space-y-3 border-b dark:border-slate-800 last:border-0">
               <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs text-slate-400 mr-2">#{idx + 1 + ((data.pagination?.page || 1) - 1) * (data.pagination?.limit || 10)}</span>
                    <span className="font-bold">{p.productName}</span>
                    {p.sku && <span className="block text-[11px] font-mono text-slate-400">Code: {p.sku}</span>}
                  </div>
                  <Badge color={p.isLowStock ? 'red' : 'green'}>{p.quantity} in stock</Badge>
               </div>
               <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                  <p>Batch: <span className="text-slate-900 dark:text-slate-300">{p.batchNumber || '-'}</span></p>
                  <p>Cost Price: <span className="text-slate-900 dark:text-slate-300">{formatMoney(p.costPrice)}</span></p>
                  <p>MRP: <span className="text-slate-900 dark:text-slate-300 font-bold">{formatMoney(p.mrp || 0)}</span></p>
                  <p>Expiry: <span className={cn(
                    "font-medium",
                    p.isExpired ? "text-red-600" : p.isNearExpiry ? "text-amber-600" : "text-slate-900 dark:text-slate-300"
                  )}>
                    {p.expiryDate ? formatDate(p.expiryDate, dateFormat) : '-'}
                  </span></p>
                  {p.isNearExpiry && (
                    <div className="col-span-2 mt-1">
                      <Badge color={p.isExpired ? "red" : "yellow"}>
                        {p.isExpired ? "EXPIRED" : "EXPIRING SOON"}
                      </Badge>
                    </div>
                  )}
               </div>
               <div className="flex gap-2 pt-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => { setEditing(p);
                    setProductRows([{
                      productName: p.productName,
                      sku: p.sku,
                      batch: p.batchNumber || '',
                      price: p.costPrice,
                      mrp: p.mrp || 0,
                      quantity: p.quantity,
                      amount: p.costPrice * p.quantity,
                      expiryDate: p.expiryDate ? p.expiryDate.slice(0, 10) : ''
                    }]);
                    setModal('form');
                  }}><Pencil className="h-4 w-4 mr-2" /> Edit</Button>
               </div>
            </div>
          )}
        />
        <Pagination pagination={data.pagination} onPage={setPage} />
      </Card>

      {/* Product Form Modal - Overhauled for Mobile Responsibility */}
      <Modal open={modal === 'form'} onClose={() => setModal(null)} title={editing ? "Edit Product" : "Add Products"} wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitProductsTable} className="space-y-6 pb-64">
          <div className="space-y-4">
            {productRows.map((row, idx) => (
              <div key={idx} className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 relative">
                <div className="flex gap-4">
                  <div className="flex-[2]">
                    {editing || (row.productId === '' && row.productName) ? (
                      <div className="relative">
                        <Input
                          label="Product Name *"
                          value={row.productName}
                          onChange={e => updateProductRow(idx, 'productName', e.target.value)}
                          placeholder="Product Name"
                          required
                          className="h-10 text-sm font-semibold"
                        />
                        {!editing && (
                          <button
                            type="button"
                            onClick={() => {
                              updateProductRow(idx, 'productName', '');
                              updateProductRow(idx, 'productId', '');
                            }}
                            className="absolute -top-1 -right-1 bg-slate-100 dark:bg-slate-700 rounded-full p-1 shadow-md hover:bg-slate-200"
                            title="Reset product selection"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <SearchableSelect
                        label="Product Name *"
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
                            updateProductRow(idx, 'productId', newProd._id);
                            updateProductRow(idx, 'productName', newProd.productName);
                            updateProductRow(idx, 'sku', newProd.sku || '');
                          }
                          return newProd;
                        }}
                        onChange={(e) => {
                          const prod = allProducts.find(p => String(p._id) === String(e.target.value));
                          updateProductRow(idx, 'productId', e.target.value);
                          updateProductRow(idx, 'productName', prod?.productName || prod?.name || e.target.label || '');
                          if (prod) {
                            updateProductRow(idx, 'price', prod.costPrice);
                            updateProductRow(idx, 'mrp', prod.mrp || 0);
                            updateProductRow(idx, 'batch', prod.batchNumber || '');
                            updateProductRow(idx, 'sku', prod.sku || '');
                            updateProductRow(idx, 'expiryDate', prod.expiryDate ? prod.expiryDate.slice(0, 10) : '');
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
                    <Input label="Product Code" value={row.sku} onChange={e => updateProductRow(idx, 'sku', e.target.value)} placeholder="Code / SKU" className="h-10 text-sm font-mono" />
                  </div>
                  <div className="flex-1">
                    <Input label="Batch NO" value={row.batch} onChange={e => updateProductRow(idx, 'batch', e.target.value)} placeholder="Batch #" required className="h-10 text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 xs:grid-cols-5 gap-3">
                  <Input label="Cost Price" type="number" min="0" step="0.01" value={row.price} onChange={e => updateProductRow(idx, 'price', e.target.value)} required className="h-10 text-sm" />
                  <Input label="MRP" type="number" min="0" step="0.01" value={row.mrp} onChange={e => updateProductRow(idx, 'mrp', e.target.value)} required className="h-10 text-sm" />
                  <Input label="QTY" type="number" min="0" value={row.quantity} onChange={e => updateProductRow(idx, 'quantity', e.target.value)} required className="h-10 text-sm" />
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">Amount</span>
                    <div className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg border text-sm font-semibold">
                      {formatMoney(row.amount)}
                    </div>
                  </div>
                  <DatePicker label="EXP Date" value={row.expiryDate} onChange={val => updateProductRow(idx, 'expiryDate', val)} required className="h-10 text-sm" position="bottom-right" />
                </div>

                {!editing && productRows.length > 1 && (
                  <button type="button" onClick={() => removeProductRow(idx)} className="absolute -top-2 -right-2 bg-white dark:bg-slate-800 p-1.5 rounded-full border shadow-sm text-red-500 hover:text-red-700">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-col md:flex-row justify-between items-start gap-6 border-t pt-6">
            {!editing && (
              <Button type="button" variant="outline" size="sm" onClick={addProductRow} className="w-full sm:w-auto">
                <Plus className="h-4 w-4 mr-1" /> Add Product Row
              </Button>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Products</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Upload Modal */}
      <Modal open={modal === 'bulk'} onClose={() => {setModal(null); setBulkResults(null); setBulkData([]);}} title="Bulk Product Upload">
        {bulkResults ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 p-6 text-emerald-700 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800">
              <p className="font-bold text-lg mb-2">Upload Processed!</p>
              <div className="grid grid-cols-2 gap-4 mt-4">
                  <div className="bg-white dark:bg-slate-800 p-3 rounded-lg shadow-sm border">
                      <p className="text-xs text-slate-400 uppercase font-bold">Created</p>
                      <p className="text-2xl font-black text-emerald-600">{bulkResults.created}</p>
                      <p className="text-[10px] text-slate-500">New listings added</p>
                  </div>
                  <div className="bg-white dark:bg-slate-800 p-3 rounded-lg shadow-sm border">
                      <p className="text-xs text-slate-400 uppercase font-bold">Updated</p>
                      <p className="text-2xl font-black text-blue-600">{bulkResults.updated}</p>
                      <p className="text-[10px] text-slate-500">Stock/Price synced</p>
                  </div>
              </div>

              {bulkResults.errors?.length > 0 && (
                  <div className="mt-4 p-3 bg-red-50 dark:bg-red-900/10 rounded-lg border border-red-100 dark:border-red-800">
                      <p className="text-xs font-bold text-red-600 uppercase flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" /> {bulkResults.errors.length} Rows Failed
                      </p>
                      <ul className="mt-1 text-[10px] text-red-500 list-disc list-inside max-h-24 overflow-y-auto">
                          {bulkResults.errors.slice(0, 5).map((e, i) => (
                              <li key={i}>{e.productName || 'Row '+i}: {e.error}</li>
                          ))}
                          {bulkResults.errors.length > 5 && <li>...and {bulkResults.errors.length - 5} more</li>}
                      </ul>
                  </div>
              )}
            </div>
            <Button onClick={() => setModal(null)} className="w-full h-12 text-lg">Close & Refresh List</Button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rounded-xl border-2 border-dashed border-slate-200 p-10 text-center dark:border-slate-800">
              <FileUp className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-2 text-sm font-medium">Click to select or drag & drop Excel file</p>
              <input type="file" accept=".xlsx,.xls" className="mt-4 w-full text-xs" onChange={handleBulkFile} />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="outline" className="flex-1" onClick={downloadTemplate}><Download className="h-4 w-4 mr-2" /> Download Template</Button>
              <Button className="flex-1" disabled={!bulkData.length} loading={saving} onClick={confirmBulkUpload}>Upload {bulkData.length} Rows</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Simple Quick Vendor Create Modal */}
      <Modal open={modal === 'vendor'} onClose={() => setModal(purchaseVendorId ? 'purchase' : 'form')} title="Quick Add Vendor">
         <form onSubmit={async (e) => {
           e.preventDefault();
           const name = e.target.name.value;
           const panVat = e.target.panVat.value;
           const registrationNumber = e.target.registrationNumber.value;
           const { data } = await api.post('/vendors', { name, panVat, registrationNumber });
           setVendors([...vendors, data.data.vendor]);
           if (modal === 'vendor' && purchaseRows.length > 0) {
             setPurchaseVendorId(data.data.vendor._id);
             setModal('purchase');
           } else {
             setForm({...form, vendor: data.data.vendor._id});
             setModal('form');
           }
         }} className="space-y-4">
            <Input name="name" label="Vendor Name *" required />
            <Input name="panVat" label="Vendor PAN" />
            <Input name="registrationNumber" label="Registration Number" />
            <Button type="submit" className="w-full">Create & Select</Button>
         </form>
      </Modal>

      {/* Simple Quick Distributor / Outlet Create Modal */}
      <Modal open={modal === 'distributor'} onClose={() => setModal('invoice')} title={`Quick Add ${entitySingular}`}>
         <form onSubmit={async (e) => {
           e.preventDefault();
           const body = {
             name: e.target.name.value,
             panVat: e.target.panVat.value,
             registrationNumber: e.target.registrationNumber.value,
             phone: e.target.phone.value,
             address: e.target.address.value
           };
           const { data } = await api.post('/distributors', body);
           setDistributors([...distributors, data.data.distributor]);
           setInvoiceDistributorId(data.data.distributor._id);
           setModal('invoice');
         }} className="space-y-4">
            <Input name="name" label={`${entitySingular} Name *`} required />
            <Input name="panVat" label={`${entitySingular} PAN`} />
            <Input name="registrationNumber" label="Registration Number" />
            <Input name="phone" label="Phone Number" />
            <Input name="address" label="Location / Address" />
            <Button type="submit" className="w-full">Create & Select</Button>
         </form>
      </Modal>

      {/* Quick Product Create Modal */}
      <Modal open={modal === 'quickProduct'} onClose={() => setModal(quickProductSource === 'purchase' ? 'purchase' : 'form')} title="Quick Add Product">
         <form onSubmit={(e) => {
           e.preventDefault();
           const name = e.target.productName.value;
           if (quickProductRowIndex !== null) {
             if (quickProductSource === 'purchase') {
               updatePurchaseRow(quickProductRowIndex, 'productName', name);
               updatePurchaseRow(quickProductRowIndex, 'productId', ''); // Mark as new product
             } else {
               updateProductRow(quickProductRowIndex, 'productName', name);
               updateProductRow(quickProductRowIndex, 'productId', ''); // Mark as new product
             }
           }
           setModal(quickProductSource === 'purchase' ? 'purchase' : 'form');
           setQuickProductRowIndex(null);
           setQuickProductSource(null);
         }} className="space-y-4">
            <Input name="productName" label="Product Name *" required placeholder="Enter product name..." autoFocus />
            <p className="text-xs text-slate-500">This will be used to identify the product. Other details like Batch and Price can be entered in the purchase row.</p>
            <Button type="submit" className="w-full">Use this Product</Button>
         </form>
      </Modal>

      {/* Purchase Entry Modal */}
      <Modal open={modal === 'purchase'} onClose={() => setModal(null)} title="New Purchase Entry" wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitPurchase} className="space-y-6 pb-64">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end bg-slate-50 dark:bg-slate-900/30 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner">
            <div className="space-y-1">
              <Select
                label="Select Vendor *"
                value={purchaseVendorId}
                onChange={e => {
                  if (e.target.value === 'NEW') setModal('vendor');
                  else setPurchaseVendorId(e.target.value);
                }}
                options={[
                  { value: '', label: 'Select vendor...' },
                  { value: 'NEW', label: '+ Add New Vendor' },
                  ...vendors.map(v => ({ value: v._id, label: v.name }))
                ]}
                required
                className="h-11"
              />
            </div>
            {purchaseVendorId && purchaseVendorId !== 'NEW' && (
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
                        <span className="text-slate-400 font-medium">Reg Number</span>
                        <span className="font-bold">{v.registrationNumber || 'N/A'}</span>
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
                placeholder="e.g. INV-2024-001"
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
                          className="h-10"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updatePurchaseRow(idx, 'productName', '');
                            updatePurchaseRow(idx, 'productId', '');
                          }}
                          className="absolute -top-1 -right-1 bg-slate-100 dark:bg-slate-700 rounded-full p-1 shadow-md hover:bg-slate-200"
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
                            updatePurchaseRow(idx, 'price', prod.costPrice);
                            updatePurchaseRow(idx, 'mrp', prod.mrp || 0);
                            updatePurchaseRow(idx, 'batch', prod.batchNumber || '');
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
                  <DatePicker label="EXP Date" value={row.expiryDate} onChange={val => updatePurchaseRow(idx, 'expiryDate', val)} required className="h-10" position="bottom-right" />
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
                <span className="text-lg font-extrabold text-primary-600">{formatMoney(calculatePurchaseTotals().netTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t pt-6">
            <Button type="button" variant="outline" onClick={() => setModal(null)} className="px-6">Cancel</Button>
            <Button type="submit" loading={saving} className="px-8">Submit Purchase</Button>
          </div>
        </form>
      </Modal>

      {/* Sales Invoice Modal */}
      <Modal open={modal === 'invoice'} onClose={() => setModal(null)} title="Create Sales Invoice" wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitInvoice} className="space-y-6 pb-48">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end bg-slate-50 dark:bg-slate-900/30 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner">
            <div className="space-y-4">
              <Select
                label={`${entitySingular} Name *`}
                value={invoiceDistributorId}
                onChange={e => {
                  if (e.target.value === 'NEW') setModal('distributor');
                  else setInvoiceDistributorId(e.target.value);
                }}
                options={[
                  { value: '', label: `Select ${entitySingular.toLowerCase()}...` },
                  { value: 'NEW', label: `+ Add New ${entitySingular}` },
                  ...distributors.map(d => ({ value: d._id, label: d.name }))
                ]}
                required
                className="h-11"
              />
            </div>

            <div className="space-y-1">
              <DatePicker
                label="Invoice Issue Date"
                value={invoiceBillDate}
                onChange={val => setInvoiceBillDate(val)}
                className="h-11"
                position="bottom"
              />
            </div>

            {invoiceDistributorId && invoiceDistributorId !== 'NEW' && (
              <div className="text-xs space-y-1 p-3 bg-white dark:bg-slate-800 rounded-lg border shadow-sm min-h-[68px] flex flex-col justify-center">
                {(() => {
                  const d = distributors.find(x => x._id === invoiceDistributorId);
                  return d ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-400">PAN / VAT</span>
                        <span className="font-bold">{d.panVat || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Phone</span>
                        <span className="font-bold">{d.phone || 'N/A'}</span>
                      </div>
                    </>
                  ) : null;
                })()}
              </div>
            )}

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
                    <SearchableSelect
                      label="Product Name"
                      className="w-full h-10 text-sm"
                      placeholder="Select product..."
                      value={row.productId}
                      selectedLabel={row.productName}
                      onChange={(e) => {
                        const prod = allProducts.find(p => String(p._id) === String(e.target.value));
                        updateInvoiceRow(idx, 'productId', e.target.value);
                        updateInvoiceRow(idx, 'productName', prod?.productName || prod?.name || e.label || '');
                        updateInvoiceRow(idx, 'batch', prod?.batchNumber || '');
                        if (prod) {
                          updateInvoiceRow(idx, 'price', prod.sellingPrice);
                          updateInvoiceRow(idx, 'mrp', prod.mrp || 0);
                        }
                      }}
                      options={[
                        ...allProducts.map(p => ({
                          value: String(p._id),
                          label: `${p.productName || p.name} (Stock: ${p.quantity})`
                        }))
                      ]}
                      required
                    />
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
              <Plus className="h-4 w-4 mr-1" /> Add Product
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
            <Button type="submit" loading={saving} className="px-8">Submit Invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Download Inventory Report Modal */}
      <Modal open={modal === 'download'} onClose={() => setModal(null)} title="Download Inventory Report">
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Filter Type</label>
            <Select
              value={downloadFilterType}
              onChange={(e) => setDownloadFilterType(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Inventory' },
                { value: 'VENDOR', label: 'Vendor Wise' }
              ]}
            />
          </div>

          {downloadFilterType === 'VENDOR' && (
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Select Vendor</label>
              <Select
                value={downloadVendorId}
                onChange={(e) => setDownloadVendorId(e.target.value)}
                options={[
                  { value: '', label: 'Select vendor...' },
                  ...vendors.map(v => ({ value: v._id, label: v.name }))
                ]}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button onClick={handleDownloadInventoryReport} loading={saving}>Download Excel</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
