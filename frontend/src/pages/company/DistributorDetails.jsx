import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, CreditCard, Receipt, History, AlertCircle, Pencil, Edit, Save, X, Phone, MapPin, Hash, Trash2, Plus, User, Printer, Download, Eye, FileText, ShoppingCart, FileUp, FileDown, Mail } from 'lucide-react';
import { api, downloadFile } from '@/api/client';
import { Card, Button, Input, Modal, Table, Spinner, Badge, Select, Textarea, DatePicker, Checkbox } from '@/components/ui';
import { formatMoney, formatDate, toLocalDateString, cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { InvoicePreview } from '@/components/InvoicePreview';

export default function DistributorDetails() {
  const { user } = useAuth();
  const isStockist = user?.role === 'STOCKIST' || window.location.pathname.startsWith('/stockist');
  const entitySingular = isStockist ? 'Outlet' : 'Distributor';
  const entityPlural = isStockist ? 'Outlets' : 'Distributors';

  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [allProducts, setAllProducts] = useState([]);
  const [modal, setModal] = useState(null); // 'payment' | 'edit-invoice' | 'new-invoice' | 'view-invoice' | 'print-confirm' | 'cheque' | 'credit-limit-warning'
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [sendingLedger, setSendingLedger] = useState(false);

  const handleSendLedgerEmail = async () => {
    if (!data?.distributor?.email) {
      alert(`This ${entitySingular.toLowerCase()} has no email address configured.`);
      return;
    }
    setSendingLedger(true);
    try {
      const endpoint = isStockist ? `/outlets/${id}/send-ledger` : `/distributors/${id}/send-ledger`;
      const res = await api.post(endpoint);
      alert(res.data.message || 'Monthly ledger statement PDF emailed successfully!');
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to send ledger email');
    } finally {
      setSendingLedger(false);
    }
  };
  const [distCheques, setDistCheques] = useState([]);
  const [editingCheque, setEditingCheque] = useState(null);
  const [chequeForm, setChequeForm] = useState({ chequeNumber: '', bankName: '', issueDate: '', cashDate: '', amount: 0, remarks: '', status: 'ISSUED' });
  const [payForm, setPayForm] = useState({ amount: 0, method: 'Cash', remarks: '', paymentDate: '' });
  const [newInvForm, setNewInvForm] = useState({
    items: [{ productName: '', productId: '', price: 0, mrp: 0, quantity: 1, amount: 0 }],
    discountPct: 0,
    vatPct: 13,
    paymentMethod: 'Credit',
    dueDate: '',
    invoiceDate: ''
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [bulkFile, setBulkFile] = useState(null);
  const [error, setError] = useState('');
  const dateFormat = user?.company?.settings?.dateFormat || 'AD';
  const printRef = useRef();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, meta, cRes] = await Promise.all([
        api.get(`/distributors/${id}`),
        api.get('/sales/metadata'),
        api.get('/cheques', { params: { distributorId: id } })
      ]);
      setData(res.data.data);
      setAllProducts(meta.data.data.products);
      setDistCheques(cRes.data.data);
    } catch (err) {
      setError(`Failed to load ${entitySingular.toLowerCase()} details`);
    } finally {
      setLoading(false);
    }
  }, [id, entitySingular]);

  useEffect(() => { load(); }, [load]);

  const handlePrint = () => {
    window.print();
  };

  const handlePrintSection = (e, title) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    const targetId = title.toLowerCase().replace(/\s+/g, '-');
    const element = document.getElementById(targetId);

    if (!element) {
      console.error("Print target not found:", targetId);
      alert("Print content not found for " + title);
      return;
    }

    const printWindow = window.open('', '_blank', 'width=1000,height=800');
    if (!printWindow) {
      alert('Please allow popups to print');
      return;
    }

    // Clean buttons and action areas from content
    let cleanContent = element.innerHTML;
    cleanContent = cleanContent.replace(/<button[^>]*>.*?<\/button>/gi, '');

    const companyLogo = user?.company?.logo || '';
    const logoHtml = companyLogo ? `<img src="${companyLogo}" style="max-height: 80px; margin-bottom: 10px;" />` : '';

    printWindow.document.write(`
      <html>
        <head>
          <title>${title} - ${distributor.name}</title>
          <style>
            body { font-family: "Times New Roman", Times, serif; padding: 0; margin: 0; color: #000; line-height: 1.4; }
            .page { padding: 40px; min-height: 297mm; box-sizing: border-box; display: flex; flex-direction: column; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; border: 2.5px solid #000; }
            th, td { border: 1px solid #000; padding: 8px; text-align: left; font-size: 14px; }
            th { background: #fff; font-weight: bold; text-transform: uppercase; border-bottom: 2px solid #000; }
            .header-main { background-color: #9e9e9e !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 25px; text-align: center; border: 2px solid #000; margin-bottom: 30px; }
            .company-title { font-size: 36px; font-weight: 900; text-transform: uppercase; margin: 10px 0; }
            .header-meta { font-size: 13px; font-weight: bold; border-top: 1px solid rgba(0,0,0,0.3); padding-top: 10px; display: flex; justify-content: center; gap: 20px; }
            .dist-box { padding: 0 15px 15px 15px; margin-bottom: 20px; font-size: 16px; font-weight: bold; }
            .text-right { text-align: right; }
            .text-red-600 { color: #000 !important; } /* High contrast for print */
            .badge { border: 1px solid #000; padding: 1px 4px; border-radius: 2px; font-size: 11px; font-weight: normal; }

            /* Remove mobile view and hidden elements */
            .hidden, .sm\\:hidden, .flex.gap-2, .no-print, button, .divide-y.sm\\:hidden, [class*="sm:hidden"], .divide-y.dark\\:divide-slate-800.sm\\:hidden { display: none !important; }
            .sm\\:table { display: table !important; }

            /* Invoice Style Footer */
            .footer-strip { display: flex; border: 2px solid #000; height: 64px; font-family: sans-serif; font-weight: bold; overflow: hidden; background: #fff; margin-top: auto; }
            .footer-part-1 { background: #9e9e9e !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0 15px; display: flex; align-items: center; gap: 10px; border-right: 2px solid #000; flex: 1; }
            .footer-part-2 { flex: 1.2; background: #cecece !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; display: flex; align-items: center; justify-content: center; border-right: 2px solid #000; text-align: center; }
            .footer-part-3 { background: #9e9e9e !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0 15px; display: flex; flex-direction: column; justify-content: center; min-width: 180px; font-size: 9px; }
          </style>
        </head>
        <body>
          <div class="page">
            <div class="header-main">
               <div style="display: flex; align-items: center; justify-content: center; gap: 20px;">
                 <div style="width: 80px; height: 80px; background: #fff; border-radius: 50%; overflow: hidden; border: 2px solid #fff;">
                   ${companyLogo ? `<img src="${companyLogo}" style="width: 100%; height: 100%; object-fit: contain;" />` : ''}
                 </div>
                 <div class="company-title">${user?.company?.name || 'Laxika Enterprises'}</div>
               </div>
               <div class="header-meta">
                 <span>Address: ${user?.company?.address || '—'}</span>
                 <span>Reg No: ${user?.company?.registrationNumber || '—'}</span>
                 <span>PAN/VAT: ${user?.company?.panVat || '—'}</span>
               </div>
            </div>

            <div style="font-size: 22px; font-weight: bold; text-align: center; margin-bottom: 20px; text-decoration: underline;">
              ${title.toUpperCase()}
            </div>

            <div class="dist-box">
               <div style="display: flex; justify-content: space-between; align-items: flex-end;">
                  <div style="flex: 1;">
                    <div style="display: flex; align-items: flex-end; margin-bottom: 8px;">
                      <span style="width: 80px;">Name:</span>
                      <span style="flex: 1; border-bottom: 1px dotted #000; font-weight: normal;">${distributor.name}</span>
                    </div>
                    <div style="display: flex; align-items: flex-end;">
                      <span style="width: 80px;">Address:</span>
                      <span style="flex: 1; border-bottom: 1px dotted #000; font-weight: normal;">${distributor.address || '—'}</span>
                    </div>
                  </div>
                  <div style="text-align: right; margin-left: 40px;">
                    Date: <span style="font-weight: normal;">${new Date().toLocaleDateString()}</span><br/>
                    Outstanding: <span style="font-size: 20px;">${formatMoney(distributor.outstandingBalance)}</span>
                  </div>
               </div>
            </div>

            <div class="content-table" style="flex: 1;">${cleanContent}</div>

            <div style="margin-top: 50px; margin-bottom: 30px; display: flex; justify-content: space-between; padding: 0 60px; font-weight: bold; font-style: italic;">
               <div style="text-align: center; width: 180px;"><div style="border-top: 2px solid #000; border-style: dotted; margin-bottom: 8px;"></div>PREPARED BY</div>
               <div style="text-align: center; width: 180px;"><div style="border-top: 2px solid #000; border-style: dotted; margin-bottom: 8px;"></div>AUTHORIZED BY</div>
            </div>

            <div class="footer-strip">
              <div class="footer-part-1">
                <div style="width: 44px; height: 44px; background: #fff; border-radius: 50%; display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid #000;">
                   <img src="/icon.jpg" style="width: 80%; height: 80%; object-fit: contain;" onerror="this.style.display='none'"/>
                </div>
                <div style="line-height: 1.1">
                  <div style="font-size: 12px; text-transform: uppercase;">Laxika Enterprises</div>
                  <div style="font-size: 8px; font-weight: normal; font-style: italic; opacity: 0.9;">Trading * Distribution * Growth</div>
                </div>
              </div>
              <div class="footer-part-2">
                <div style="font-size: 8px; text-transform: uppercase; color: #444; margin-bottom: 2px;">Powered By</div>
                <div style="font-size: 11px; font-weight: 900; text-transform: uppercase;">Royal Consultancy Services</div>
                <div style="font-size: 8px;">📍 Koteshwor-32, Kathmandu</div>
              </div>
              <div class="footer-part-3">
                <div style="display: flex; justify-content: space-between;"><span>📧</span> <span>contact@rcs.com.np</span></div>
                <div style="display: flex; justify-content: space-between; margin: 3px 0;"><span>📞</span> <span>9741812381 | 9827765508</span></div>
                <div style="display: flex; justify-content: space-between;"><span>🌐</span> <span>www.rcs.com.np</span></div>
              </div>
            </div>
          </div>

          <script>
            window.onload = function() {
              window.print();
              setTimeout(() => { window.close(); }, 1000);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const exportToCSV = (dataList, filename, headers) => {
    const csvRows = [];

    // Header Branding & Info
    csvRows.push(`"LAXIKA ENTERPRISES - PROFESSIONAL REPORT"`);
    csvRows.push(`"Company:",${JSON.stringify(user?.company?.name || '')}`);
    csvRows.push(`"Address:",${JSON.stringify(user?.company?.address || '')}`);
    csvRows.push("");
    csvRows.push(`"${entitySingular.toUpperCase()} DETAILS"`);
    csvRows.push(`"Name:",${JSON.stringify(data?.distributor?.name)}`);
    csvRows.push(`"Outstanding Balance:",${JSON.stringify(formatMoney(data?.distributor?.outstandingBalance))}`);
    csvRows.push("");
    csvRows.push(`"REPORT: ${filename.replace(/_/g, ' ')}"`);
    csvRows.push(`"Generated On:",${JSON.stringify(new Date().toLocaleString())}`);
    csvRows.push("");

    // Table Headers
    csvRows.push(headers.map(h => h.label).join(','));

    // Data Rows
    for (const row of dataList) {
      csvRows.push(headers.map(h => {
        let val = typeof h.key === 'function' ? h.key(row) : row[h.key];
        return JSON.stringify(val || '');
      }).join(','));
    }

    csvRows.push("");
    csvRows.push(`"--- END OF REPORT ---"`);
    csvRows.push(`"Powered by Laxika Enterprises"`);

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('hidden', '');
    a.setAttribute('href', url);
    a.setAttribute('download', `${filename}.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const submitPayment = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      // Map frontend labels to backend enum if needed, or just use correct values
      const methodMap = {
        'Cash': 'CASH',
        'Online/QR': 'BANK_TRANSFER',
        'Cheque': 'CHEQUE'
      };
      await api.post('/payments', {
        ...payForm,
        method: methodMap[payForm.method] || payForm.method,
        distributorId: id
      });
      setModal(null);
      setPayForm({ amount: 0, method: 'Cash', remarks: '' });
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Payment failed');
    } finally { setSaving(false); }
  };

  const submitNewInvoice = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await api.post('/sales-invoices', {
        ...newInvForm,
        invoiceDate: newInvForm.invoiceDate,
        saleDate: newInvForm.invoiceDate,
        distributorId: id
      });
      setSelectedInvoice(res.data.data);
      setModal('print-confirm');
      setNewInvForm({
        items: [{ productName: '', productId: '', price: 0, quantity: 1, amount: 0 }],
        discountPct: 0,
        vatPct: 13,
        paymentMethod: 'Credit',
        dueDate: '',
        invoiceDate: ''
      });
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Invoice creation failed');
    } finally { setSaving(false); }
  };

  const updateInvoice = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await api.patch(`/sales-invoices/${editingInvoice._id}`, editingInvoice);
      setModal(null);
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed');
    } finally { setSaving(false); }
  };

  const deleteInv = async (invId) => {
    if (!window.confirm(`Are you sure you want to delete this invoice? This will adjust the ${entitySingular.toLowerCase()} outstanding balance.`)) return;
    try {
      await api.delete(`/sales-invoices/${invId}`);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Delete failed');
    }
  };

  const deletePayment = async (payId) => {
    if (!window.confirm(`Are you sure you want to remove this payment record? This will increase the ${entitySingular.toLowerCase()} outstanding balance.`)) return;
    try {
      await api.delete(`/payments/${payId}`);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Delete failed');
    }
  };

  const openEditInvoice = (h) => {
    const inv = invoices.find(i => i._id?.toString() === h.id?.toString());
    if (inv) {
      setEditingInvoice({
        ...inv,
        dueDate: inv.dueDate ? String(inv.dueDate).split('T')[0] : ''
      });
      setModal('edit-invoice');
    }
  };

  const openEditPayment = (h) => {
    const pay = payments.find(p => p._id?.toString() === h.id?.toString());
    if (pay) {
      setEditingPayment(pay);
      setPayForm({
        amount: pay.amount,
        method: pay.method || 'CASH',
        remarks: pay.remarks || '',
        paymentDate: pay.paymentDate ? String(pay.paymentDate).split('T')[0] : ''
      });
      setModal('edit-payment-record');
    }
  };

  const updatePaymentRecord = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      await api.patch(`/payments/${editingPayment._id}`, payForm);
      setModal(null); setEditingPayment(null);
      setPayForm({ amount: 0, method: 'CASH', remarks: '', paymentDate: '' });
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed');
    } finally { setSaving(false); }
  };

  const submitCheque = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      if (editingCheque) await api.patch(`/cheques/${editingCheque._id}`, chequeForm);
      else await api.post('/cheques', { ...chequeForm, distributor: id });
      setModal(null); setEditingCheque(null);
      setChequeForm({ chequeNumber: '', bankName: '', issueDate: '', cashDate: '', amount: 0, remarks: '', status: 'ISSUED' });
      load();
    } catch (err) {
      const msg = err.response?.data?.message || 'Operation failed';
      const details = err.response?.data?.details;
      if (details && Array.isArray(details)) {
        setError(`${msg}: ${details.map(d => d.message).join(', ')}`);
      } else {
        setError(msg);
      }
    } finally { setSaving(false); }
  };

  const deleteCheque = async (cid) => {
    if (!window.confirm('Are you sure you want to delete this cheque record?')) return;
    try {
      await api.delete(`/cheques/${cid}`);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Delete failed');
    }
  };

  const handleBulkUpload = async (e) => {
    e?.preventDefault();
    if (!bulkFile) return;

    const formData = new FormData();
    formData.append('file', bulkFile);
    setUploading(true);
    try {
      const res = await api.post(`/distributors/${id}/bulk-transactions`, formData);
      alert(res.data.message);
      setModal(null);
      setBulkFile(null);
      load();
    } catch (err) {
      alert(err.response?.data?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const downloadTemplate = () => {
    downloadFile('/reports/bulk-upload-sample?type=TRANSACTION', `${entitySingular}_Bulk_Template.xlsx`);
  };

  const addEditRow = () => {
    const next = { ...editingInvoice };
    next.items.push({ productName: '', price: 0, mrp: 0, quantity: 1, amount: 0 });
    setEditingInvoice(next);
  };

  const updateEditRow = (idx, field, value) => {
    const next = { ...editingInvoice };
    next.items[idx][field] = value;
    if (field === 'price' || field === 'quantity') {
      next.items[idx].amount = (Number(next.items[idx].price) || 0) * (Number(next.items[idx].quantity) || 0);
    }
    setEditingInvoice(next);
  };

  const removeEditRow = (idx) => {
    const next = { ...editingInvoice };
    if (next.items.length === 1) return;
    next.items = next.items.filter((_, i) => i !== idx);
    setEditingInvoice(next);
  };

  const addNewInvRow = () => {
    setNewInvForm({
      ...newInvForm,
      items: [...newInvForm.items, { productName: '', productId: '', price: 0, mrp: 0, quantity: 1, amount: 0 }]
    });
  };

  const updateNewInvRow = (idx, field, value) => {
    const next = { ...newInvForm };
    next.items[idx][field] = value;
    if (field === 'price' || field === 'quantity') {
      next.items[idx].amount = (Number(next.items[idx].price) || 0) * (Number(next.items[idx].quantity) || 0);
    }
    setNewInvForm(next);
  };

  const removeNewInvRow = (idx) => {
    if (newInvForm.items.length === 1) return;
    setNewInvForm({
      ...newInvForm,
      items: newInvForm.items.filter((_, i) => i !== idx)
    });
  };

  const calculateNewInvTotals = () => {
    const totalAmount = newInvForm.items.reduce((sum, row) => sum + row.amount, 0);
    const discount = (totalAmount * newInvForm.discountPct) / 100;
    const taxableAmount = totalAmount - discount;
    const vat = (taxableAmount * newInvForm.vatPct) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  const calculateEditTotals = () => {
    if (!editingInvoice) return { totalAmount: 0, discount: 0, taxableAmount: 0, vat: 0, netTotal: 0 };
    const totalAmount = editingInvoice.items.reduce((sum, row) => sum + row.amount, 0);
    const discount = (totalAmount * (editingInvoice.discountPct || 0)) / 100;
    const taxableAmount = totalAmount - discount;
    const vat = (taxableAmount * (editingInvoice.vatPct || 0)) / 100;
    const netTotal = taxableAmount + vat;
    return { totalAmount, discount, taxableAmount, vat, netTotal };
  };

  if (loading) return <Spinner />;
  if (!data) return <div className="p-8 text-center text-red-500">{error || `${entitySingular} not found`}</div>;

  const { distributor, invoices, payments, aging, history } = data;

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center no-print">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="p-2">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">{distributor.name}</h1>
            <Badge color={distributor.status === 'ACTIVE' ? 'green' : 'red'}>{distributor.status}</Badge>
          </div>
        </div>
        <div className="sm:ml-auto flex items-center gap-2">
          {distributor.email && (
            <Button variant="outline" size="sm" loading={sendingLedger} onClick={handleSendLedgerEmail} className="gap-2">
              <Mail className="h-4 w-4 text-primary-600" /> Email Ledger PDF
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3 no-print">
        {/* Profile Card */}
        <Card className="md:col-span-1 p-4 sm:p-5 space-y-4">
          <h3 className="font-bold border-b pb-2 flex items-center gap-2">
            <User className="h-4 w-4 text-primary-600" /> Basic Info
          </h3>
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2 text-slate-600">
              <Phone className="h-4 w-4 shrink-0" />
              <span>{distributor.phone || 'N/A'}</span>
            </div>
            <div className="flex items-start gap-2 text-slate-600">
              <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{distributor.address || 'N/A'}</span>
            </div>
            <div className="flex items-start gap-2 text-slate-600">
              <Hash className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p>PAN: {distributor.panVat || 'N/A'}</p>
                <p>Reg: {distributor.registrationNumber || 'N/A'}</p>
              </div>
            </div>
          </div>
          <div className="pt-4 border-t space-y-2">
            <p className="text-xs uppercase tracking-wider text-slate-400 font-bold">Financial Summary</p>
            <div className="flex justify-between items-center text-sm">
              <span className="text-slate-500">Credit Limit:</span>
              <span className="font-semibold">{formatMoney(distributor.creditLimit)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500 text-sm">Outstanding:</span>
              <span className="font-bold text-red-600 text-lg">{formatMoney(distributor.outstandingBalance)}</span>
            </div>
            <div className="pt-2 grid grid-cols-1 xs:grid-cols-2 gap-2">
              <Button
                className="col-span-1 xs:col-span-2 w-full"
                onClick={() => {
                  if (distributor.outstandingBalance > distributor.creditLimit) {
                    setModal('credit-limit-warning');
                  } else {
                    setModal('new-invoice');
                  }
                }}
              >
                <Plus className="h-4 w-4 mr-2" /> New Invoice
              </Button>
              <Button className="w-full" variant="outline" onClick={() => setModal('payment')}>
                <CreditCard className="h-4 w-4 mr-1 sm:mr-2" /> <span className="truncate">Record Payment</span>
              </Button>
              <Button className="w-full" variant="outline" onClick={() => { setEditingCheque(null); setChequeForm({ chequeNumber: '', bankName: '', issueDate: '', cashDate: '', amount: 0, remarks: '', status: 'ISSUED' }); setModal('cheque'); }}>
                <Plus className="h-4 w-4 mr-1 sm:mr-2" /> <span className="truncate">Cheque</span>
              </Button>

              <div className="col-span-1 xs:col-span-2 pt-2">
                <Button
                  className="w-full border-dashed"
                  variant="outline"
                  onClick={() => setModal('bulk-upload')}
                >
                  <FileUp className="h-4 w-4 mr-2" /> Upload Record
                </Button>
                <p className="text-[10px] text-slate-400 mt-1 text-center italic">Upload Ledger Excel (Old Transactions)</p>
              </div>

              {distributor.isLinked && (
                <div className="col-span-1 xs:col-span-2 pt-2">
                  <Button
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => downloadFile(`/distributors/${id}/stock-report`, `Stock_Report_${distributor.name.replace(/\s+/g, '_')}.xlsx`)}
                  >
                    <Download className="h-4 w-4 mr-2" /> Get Stock
                  </Button>
                  <p className="text-[10px] text-slate-400 mt-1 text-center italic">Download linked stockist inventory stock report</p>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Aging & Recent Invoices */}
        <div className="md:col-span-2 space-y-6">
          <Card className="p-0 overflow-hidden" id="aging-report">
             <div className="bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4 border-b flex flex-wrap justify-between items-center gap-2">
                <h3 className="font-bold flex items-center gap-2 text-sm sm:text-base"><AlertCircle className="h-4 w-4 text-orange-500" /> Aging Report (Unpaid)</h3>
                <div className="flex gap-1 sm:gap-2 ml-auto">
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={(e) => handlePrintSection(e, 'Aging Report')}>
                    <Printer className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={() => exportToCSV(aging, `Aging_${distributor.name}`, [
                    { label: 'Invoice #', key: 'invoiceNumber' },
                    { label: 'Date', key: (r) => formatDate(r.date, dateFormat) },
                    { label: 'Age (Days)', key: 'ageDays' },
                    { label: 'Due Amount', key: 'amount' }
                  ])}>
                    <Download className="h-4 w-4" />
                  </Button>
                </div>
             </div>
             <Table
                columns={['Invoice #', 'Date', 'Age', 'Due Amount']}
                data={aging}
                renderRow={(row) => (
                  <tr key={row.invoiceNumber}>
                    <td className="table-td font-medium">{row.invoiceNumber}</td>
                    <td className="table-td text-xs">{formatDate(row.date, dateFormat)}</td>
                    <td className="table-td">
                      <Badge color={row.ageDays > 30 ? 'red' : row.ageDays > 15 ? 'yellow' : 'blue'}>
                        {row.ageDays} days
                      </Badge>
                    </td>
                    <td className="table-td font-bold text-red-600">{formatMoney(row.amount)}</td>
                  </tr>
                )}
                mobileRender={(row) => (
                  <div key={row.invoiceNumber} className="p-3 border-b flex justify-between items-center">
                    <div>
                      <p className="text-xs font-mono text-slate-500">{row.invoiceNumber}</p>
                      <p className="text-sm font-bold text-red-600">{formatMoney(row.amount)}</p>
                    </div>
                    <Badge color={row.ageDays > 30 ? 'red' : row.ageDays > 15 ? 'yellow' : 'blue'}>{row.ageDays}d</Badge>
                  </div>
                )}
             />
          </Card>

          <Card className="p-0 overflow-hidden" id="transaction-history">
             <div className="bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4 border-b flex flex-wrap justify-between items-center gap-2">
                <h3 className="font-bold flex items-center gap-2 text-sm sm:text-base"><Receipt className="h-4 w-4 text-blue-500" /> Transaction History</h3>
                <div className="flex gap-1 sm:gap-2 ml-auto">
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={(e) => handlePrintSection(e, 'Transaction History')}>
                    <Printer className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={() => exportToCSV(history, `History_${distributor.name}`, [
                    { label: 'Date', key: (r) => formatDate(r.date, dateFormat) },
                    { label: 'Type', key: 'type' },
                    { label: 'Ref', key: 'ref' },
                    { label: 'Method', key: 'method' },
                    { label: 'Amount', key: 'amount' }
                  ])}>
                    <Download className="h-4 w-4" />
                  </Button>
                </div>
             </div>
             <Table
                columns={['Date', 'Type', 'Ref / Method', 'Amount', 'Actions']}
                data={history}
                renderRow={(h, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="table-td text-xs">{formatDate(h.date, dateFormat)}</td>
                    <td className="table-td">
                      <Badge color={h.type === 'INVOICE' ? 'blue' : h.type === 'SALES_RETURN' ? 'purple' : 'green'}>{h.type}</Badge>
                    </td>
                    <td className="table-td">
                      <div>
                        <p className="font-medium text-xs">{h.ref}</p>
                        <p className="text-[10px] text-slate-400">{h.method || h.reason}</p>
                      </div>
                    </td>
                    <td className={`table-td font-bold ${h.type === 'INVOICE' ? 'text-red-600' : 'text-emerald-600'}`}>
                      {h.type === 'INVOICE' ? '+' : '-'}{formatMoney(h.amount)}
                    </td>
                    <td className="table-td no-print">
                      <div className="flex gap-1">
                        {h.type === 'INVOICE' && (
                          <>
                            <button type="button" onClick={() => openEditInvoice(h)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded" title="Edit Invoice">
                              <Edit className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => deleteInv(h.id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded" title="Delete Invoice">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        {h.type === 'PAYMENT' && (
                          <>
                            <button type="button" onClick={() => openEditPayment(h)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded" title="Edit Payment">
                              <Edit className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => deletePayment(h.id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded" title="Delete Payment">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                mobileRender={(h, idx) => (
                  <div key={idx} className="p-3 border-b flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold">{formatDate(h.date, dateFormat)}</p>
                      <p className="text-slate-400">{h.ref} { (h.method || h.reason) && `· ${h.method || h.reason}`}</p>
                    </div>
                    <div className="text-right flex items-center gap-2">
                      <div>
                        <p className={`font-bold ${h.type === 'INVOICE' ? 'text-red-600' : 'text-emerald-600'}`}>
                           {h.type === 'INVOICE' ? '+' : '-'}{formatMoney(h.amount)}
                        </p>
                        <Badge color={h.type === 'INVOICE' ? 'blue' : h.type === 'SALES_RETURN' ? 'purple' : 'green'} className="mt-0.5">{h.type}</Badge>
                      </div>
                      <div className="flex gap-1 ml-1 no-print">
                        {h.type === 'INVOICE' && (
                          <>
                            <button type="button" onClick={() => openEditInvoice(h)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded" title="Edit Invoice">
                              <Edit className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => deleteInv(h.id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded" title="Delete Invoice">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        {h.type === 'PAYMENT' && (
                          <>
                            <button type="button" onClick={() => openEditPayment(h)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded" title="Edit Payment">
                              <Edit className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => deletePayment(h.id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded" title="Delete Payment">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
             />
          </Card>

          <Card className="p-0 overflow-hidden" id="cheque-report">
             <div className="bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4 border-b flex justify-between items-center">
                <h3 className="font-bold flex items-center gap-2 text-sm sm:text-base"><History className="h-4 w-4 text-purple-500" /> Pending & Cashed Cheques</h3>
                <div className="flex gap-1 sm:gap-2">
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={(e) => handlePrintSection(e, 'Cheque Report')}>
                    <Printer className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="p-1.5 h-8 w-8" onClick={() => exportToCSV(distCheques, `Cheques_${distributor.name}`, [
                    { label: 'Issue Date', key: (r) => r.issueDate ? formatDate(r.issueDate, dateFormat) : '' },
                    { label: 'Cash Date', key: (r) => formatDate(r.cashDate, dateFormat) },
                    { label: 'Cheque #', key: 'chequeNumber' },
                    { label: 'Bank', key: 'bankName' },
                    { label: 'Amount', key: 'amount' },
                    { label: 'Status', key: 'status' }
                  ])}>
                    <Download className="h-4 w-4" />
                  </Button>
                </div>
             </div>
             <Table
                columns={['Issue Date', 'Cash Date', 'Cheque #', 'Bank', 'Amount', 'Status', 'Actions']}
                data={distCheques}
                renderRow={(c) => (
                  <tr key={c._id}>
                    <td className="table-td text-xs text-slate-500">{c.issueDate ? formatDate(c.issueDate, dateFormat) : '-'}</td>
                    <td className="table-td text-xs">{formatDate(c.cashDate, dateFormat)}</td>
                    <td className="table-td font-medium">{c.chequeNumber}</td>
                    <td className="table-td text-xs">{c.bankName}</td>
                    <td className="table-td font-bold">{formatMoney(c.amount)}</td>
                    <td className="table-td">
                      <Badge color={c.status === 'CASHED' ? 'green' : c.status === 'BOUNCED' ? 'red' : 'blue'}>
                        {c.status}
                      </Badge>
                    </td>
                    <td className="table-td">
                      <div className="flex gap-1">
                        {c.status !== 'CASHED' ? (
                          <>
                            <button className="p-1 text-primary-600 hover:bg-primary-50 rounded"
                              onClick={() => {
                                setEditingCheque(c);
                                setChequeForm({ ...c, distributor: c.distributor?._id || id });
                                setModal('cheque');
                              }}>
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button className="p-1 text-red-600 hover:bg-red-50 rounded" onClick={() => deleteCheque(c._id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="text-[10px] text-slate-400 uppercase font-bold">Locked</span>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                mobileRender={(c) => (
                  <div key={c._id} className="p-3 border-b flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">{c.chequeNumber} · {c.bankName}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Cash Date: {formatDate(c.cashDate, dateFormat)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-slate-900 dark:text-white">{formatMoney(c.amount)}</p>
                      <Badge color={c.status === 'CASHED' ? 'green' : c.status === 'BOUNCED' ? 'red' : 'blue'} className="mt-0.5">{c.status}</Badge>
                    </div>
                  </div>
                )}
             />
          </Card>
        </div>
      </div>

      <Card className="overflow-hidden no-print">
         <div className="bg-slate-50 dark:bg-slate-900/50 p-4 border-b flex justify-between items-center">
            <h3 className="font-bold">Detailed Invoices</h3>
         </div>
         <Table
            columns={['Inv #', 'Date', 'Total', 'Paid', 'Due', 'Method', 'Actions']}
            data={invoices}
            renderRow={(inv) => (
              <tr key={inv._id} className="text-sm">
                <td className="table-td font-mono text-xs">{inv.invoiceNumber}</td>
                <td className="table-td">{formatDate(inv.saleDate, dateFormat)}</td>
                <td className="table-td font-bold">{formatMoney(inv.netTotal)}</td>
                <td className="table-td text-emerald-600">{formatMoney(inv.amountPaid)}</td>
                <td className="table-td text-red-600 font-semibold">{formatMoney(inv.balanceDue)}</td>
                <td className="table-td text-xs text-slate-500">{inv.paymentMethod}</td>
                <td className="table-td">
                   <div className="flex gap-1">
                     <Button size="sm" variant="ghost" title="View/Print" onClick={() => { setSelectedInvoice(inv); setModal('view-invoice'); }}>
                        <Printer className="h-4 w-4" />
                     </Button>
                     <Button size="sm" variant="ghost" onClick={() => { setEditingInvoice(inv); setModal('edit-invoice'); }}>
                        <Pencil className="h-4 w-4" />
                     </Button>
                     <Button size="sm" variant="ghost" className="text-red-500 hover:bg-red-50" onClick={() => deleteInv(inv._id)}>
                        <Trash2 className="h-4 w-4" />
                     </Button>
                   </div>
                </td>
              </tr>
            )}
            mobileRender={(inv) => (
              <div key={inv._id} className="p-4 border-b space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-xs font-mono text-slate-500">{inv.invoiceNumber}</span>
                    <p className="font-bold">{formatMoney(inv.netTotal)}</p>
                    <p className="text-xs text-slate-400">{formatDate(inv.saleDate, dateFormat)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-red-600 font-bold">Due: {formatMoney(inv.balanceDue)}</p>
                    <Badge color={inv.balanceDue <= 0 ? 'green' : 'red'}>{inv.balanceDue <= 0 ? 'PAID' : 'DUE'}</Badge>
                  </div>
                </div>
                <div className="flex gap-2 justify-end pt-2">
                  <Button size="sm" variant="outline" onClick={() => { setSelectedInvoice(inv); setModal('view-invoice'); }}>
                    <Printer className="h-3.5 w-3.5 mr-1" /> View
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setEditingInvoice(inv); setModal('edit-invoice'); }}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
         />
      </Card>

      {/* Print Confirmation Modal */}
      <Modal open={modal === 'print-confirm'} onClose={() => setModal(null)} title="Invoice Issued Successfully">
         <div className="p-4 text-center space-y-4">
            <div className="mx-auto w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center">
               <Receipt className="w-8 h-8" />
            </div>
            <p className="font-medium text-slate-700">Invoice {selectedInvoice?.invoiceNumber} has been generated.</p>
            <p className="text-sm text-slate-500">Would you like to print or download the invoice now?</p>
            <div className="flex gap-3 justify-center pt-4">
               <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Later</Button>
               <Button className="flex-1" onClick={() => { setModal('view-invoice'); setTimeout(handlePrint, 500); }}>
                  <Printer className="h-4 w-4 mr-2" /> Print Now
               </Button>
            </div>
         </div>
      </Modal>

      {/* View Invoice Modal */}
      <Modal open={modal === 'view-invoice'} onClose={() => setModal(null)} title={`Invoice ${selectedInvoice?.invoiceNumber}`} wide>
         <div className="flex justify-end gap-2 mb-4 no-print px-4">
            <Button variant="outline" size="sm" onClick={handlePrint}><Printer className="h-4 w-4 mr-2" /> Print / Download PDF</Button>
            <Button variant="outline" size="sm" onClick={() => setModal(null)}>Close</Button>
         </div>
         <div className="preview-container max-h-[75vh] overflow-y-auto">
            <div className="preview-scaling-wrap">
               <InvoicePreview invoice={selectedInvoice} company={user?.company} distributor={distributor} dateFormat={dateFormat} />
            </div>
         </div>
      </Modal>

      {/* Payment Modal */}
      <Modal open={modal === 'payment'} onClose={() => setModal(null)} title="Record Payment">
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitPayment} className="space-y-4">
          <Input label="Amount Paid *" type="number" required min="1" value={payForm.amount} onChange={e => setPayForm({...payForm, amount: e.target.value})} />
          <Select
            label="Payment Method *"
            required
            options={[
              { value: 'Cash', label: 'Cash' },
              { value: 'Online/QR', label: 'Online/QR' },
              { value: 'Cheque', label: 'Cheque' }
            ]}
            value={payForm.method}
            onChange={e => setPayForm({...payForm, method: e.target.value})}
          />
          <DatePicker
            label="Payment Date"
            value={payForm.paymentDate}
            onChange={val => setPayForm({...payForm, paymentDate: val})}
          />
          <Textarea label="Remarks" value={payForm.remarks} onChange={e => setPayForm({...payForm, remarks: e.target.value})} />
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      {/* New Invoice Modal */}
      <Modal open={modal === 'new-invoice'} onClose={() => setModal(null)} title="Create Sales Invoice" wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitNewInvoice} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end bg-slate-50 dark:bg-slate-900/30 p-4 rounded-xl border">
            <div className="space-y-3">
               <Input label={entitySingular} value={distributor.name} disabled className="bg-slate-100" />
               <div className="grid grid-cols-2 gap-3">
                 <DatePicker label="Invoice Issue Date" value={newInvForm.invoiceDate} onChange={(val) => setNewInvForm({...newInvForm, invoiceDate: val})} />
                 <DatePicker label="Due Date" value={newInvForm.dueDate} onChange={(val) => setNewInvForm({...newInvForm, dueDate: val})} />
               </div>
            </div>

            <div className="bg-white dark:bg-slate-800 p-3 rounded-lg border">
              <p className="text-sm font-medium mb-2">Payment Method *</p>
              <div className="flex flex-wrap gap-4">
                {['Cash', 'Online/QR', 'Cheque', 'Credit'].map(method => (
                  <Checkbox
                    key={method}
                    label={method}
                    checked={newInvForm.paymentMethod === method}
                    onChange={() => setNewInvForm({...newInvForm, paymentMethod: method})}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {newInvForm.items.map((row, idx) => (
              <div key={idx} className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 relative">
                <div className="flex gap-4">
                  <div className="flex-[2]">
                    <Select
                      label="Product Name"
                      className="w-full"
                      value={row.productId}
                      onChange={(e) => {
                        const prod = allProducts.find(p => p._id === e.target.value);
                        updateNewInvRow(idx, 'productId', e.target.value);
                        updateNewInvRow(idx, 'productName', prod?.productName || '');
                        updateNewInvRow(idx, 'batch', prod?.batchNumber || '');
                        if (prod) {
                          updateNewInvRow(idx, 'price', prod.sellingPrice);
                          updateNewInvRow(idx, 'mrp', prod.mrp || 0);
                        }
                      }}
                      options={[
                        { value: '', label: 'Select product...' },
                        ...allProducts.map(p => ({ value: p._id, label: `${p.productName} (Stock: ${p.quantity})` }))
                      ]}
                      required
                    />
                  </div>
                  <div className="flex-1">
                    <Input label="Batch NO" value={row.batch} onChange={e => updateNewInvRow(idx, 'batch', e.target.value)} placeholder="Batch" />
                  </div>
                </div>

                <div className="grid grid-cols-2 xs:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">MRP</span>
                    <div className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg border text-sm font-semibold">
                      {formatMoney(row.mrp)}
                    </div>
                  </div>
                  <Input label="Unit Price" type="number" min="0" step="0.01" value={row.price} onChange={e => updateNewInvRow(idx, 'price', e.target.value)} required className="h-10" />
                  <Input label="QTY" type="number" min="1" value={row.quantity} onChange={e => updateNewInvRow(idx, 'quantity', e.target.value)} required className="h-10" />
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">Amount</span>
                    <div className="h-10 px-3 flex items-center bg-primary-50 dark:bg-primary-900/10 rounded-lg border border-primary-100 dark:border-primary-900/30 text-sm font-black text-primary-600">
                      {formatMoney(row.amount)}
                    </div>
                  </div>
                </div>

                {newInvForm.items.length > 1 && (
                  <button type="button" onClick={() => removeNewInvRow(idx)} className="absolute -top-2 -right-2 bg-white dark:bg-slate-800 p-1.5 rounded-full border shadow-sm text-red-500 hover:text-red-700">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <Button type="button" variant="outline" size="sm" onClick={addNewInvRow} className="w-full sm:w-auto">
            <Plus className="h-4 w-4 mr-1" /> Add Product
          </Button>

          <div className="flex flex-col items-end gap-2 border-t pt-4">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 w-full max-w-xs text-sm">
              <span className="text-slate-500">Total Amount:</span>
              <span className="font-bold text-right">{formatMoney(calculateNewInvTotals().totalAmount)}</span>

              <span className="text-slate-500 flex items-center">Discount %:</span>
              <Input type="number" min="0" max="100" step="0.001" className="h-8 text-right" value={newInvForm.discountPct} onChange={e => setNewInvForm({...newInvForm, discountPct: Number(e.target.value)})} />

              <span className="text-slate-500">Discount:</span>
              <span className="font-semibold text-right text-red-500">-{formatMoney(calculateNewInvTotals().discount)}</span>

              <span className="text-slate-500">Taxable Amount:</span>
              <span className="font-bold text-right">{formatMoney(calculateNewInvTotals().taxableAmount)}</span>

              <span className="text-slate-500 flex items-center">VAT %:</span>
              <Input type="number" min="0" max="100" step="0.001" className="h-8 text-right" value={newInvForm.vatPct} onChange={e => setNewInvForm({...newInvForm, vatPct: Number(e.target.value)})} />

              <span className="text-slate-500">VAT:</span>
              <span className="font-semibold text-right">+{formatMoney(calculateNewInvTotals().vat)}</span>

              <div className="col-span-2 border-t mt-2 pt-2 grid grid-cols-2">
                <span className="text-base font-bold">Net Total:</span>
                <span className="text-base font-bold text-right text-primary-600">{formatMoney(calculateNewInvTotals().netTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Generate Invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Invoice Modal */}
      <Modal open={modal === 'edit-invoice'} onClose={() => setModal(null)} title={`Edit Invoice ${editingInvoice?.invoiceNumber}`} wide>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={updateInvoice} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end bg-slate-50 dark:bg-slate-900/30 p-4 rounded-xl border">
            <div className="space-y-3">
               <Input label="Customer Name" value={editingInvoice?.customerName || ''} onChange={e => setEditingInvoice({...editingInvoice, customerName: e.target.value})} />
               <div className="grid grid-cols-2 gap-3">
                 <DatePicker
                   label="Invoice Issue Date"
                   value={editingInvoice?.saleDate || editingInvoice?.invoiceDate || ''}
                   onChange={(val) => setEditingInvoice({...editingInvoice, saleDate: val, invoiceDate: val})}
                 />
                 <DatePicker
                   label="Due Date"
                   value={editingInvoice?.dueDate ? (typeof editingInvoice.dueDate === 'string' ? editingInvoice.dueDate.split('T')[0] : editingInvoice.dueDate) : ''}
                   onChange={(val) => setEditingInvoice({...editingInvoice, dueDate: val})}
                 />
               </div>
            </div>

            <div className="bg-white dark:bg-slate-800 p-3 rounded-lg border">
              <p className="text-sm font-medium mb-2">Payment Method *</p>
              <div className="flex flex-wrap gap-4">
                {['Cash', 'Online/QR', 'Cheque', 'Credit'].map(method => (
                  <Checkbox
                    key={method}
                    label={method}
                    checked={editingInvoice?.paymentMethod === method}
                    onChange={() => setEditingInvoice({...editingInvoice, paymentMethod: method})}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {editingInvoice?.items.map((row, idx) => (
              <div key={idx} className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 relative">
                <div className="flex gap-4">
                  <div className="flex-[2]">
                    <Input
                      label="Product Name"
                      className="w-full"
                      value={row.productName}
                      onChange={e => updateEditRow(idx, 'productName', e.target.value)}
                      required
                    />
                  </div>
                  <div className="flex-1">
                    <Input label="Batch NO" value={row.batch || ''} onChange={e => updateEditRow(idx, 'batch', e.target.value)} placeholder="Batch" className="h-10" />
                  </div>
                </div>

                <div className="grid grid-cols-2 xs:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">MRP</span>
                    <div className="h-10 px-3 flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg border text-sm font-semibold">
                      {formatMoney(row.mrp || 0)}
                    </div>
                  </div>
                  <Input label="Unit Price" type="number" min="0" step="0.01" value={row.price} onChange={e => updateEditRow(idx, 'price', e.target.value)} required className="h-10" />
                  <Input label="QTY" type="number" min="1" value={row.quantity} onChange={e => updateEditRow(idx, 'quantity', e.target.value)} required className="h-10" />
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-slate-400 uppercase">Amount</span>
                    <div className="h-10 px-3 flex items-center bg-primary-50 dark:bg-primary-900/10 rounded-lg border border-primary-100 dark:border-primary-900/30 text-sm font-black text-primary-600">
                      {formatMoney(row.amount)}
                    </div>
                  </div>
                </div>

                {editingInvoice.items.length > 1 && (
                  <button type="button" onClick={() => removeEditRow(idx)} className="absolute -top-2 -right-2 bg-white dark:bg-slate-800 p-1.5 rounded-full border shadow-sm text-red-500 hover:text-red-700">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <Button type="button" variant="outline" size="sm" onClick={addEditRow} className="w-full sm:w-auto">
            <Plus className="h-4 w-4 mr-1" /> Add Product
          </Button>

          <div className="flex flex-col items-end gap-2 border-t pt-4">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 w-full max-w-xs text-sm">
              <span className="text-slate-500">Total Amount:</span>
              <span className="font-bold text-right">{formatMoney(calculateEditTotals().totalAmount)}</span>

              <span className="text-slate-500 flex items-center">Discount %:</span>
              <Input type="number" min="0" max="100" step="0.001" className="h-8 text-right" value={editingInvoice?.discountPct || 0} onChange={e => setEditingInvoice({...editingInvoice, discountPct: Number(e.target.value)})} />

              <span className="text-slate-500">Discount:</span>
              <span className="font-semibold text-right text-red-500">-{formatMoney(calculateEditTotals().discount)}</span>

              <span className="text-slate-500">Taxable Amount:</span>
              <span className="font-bold text-right">{formatMoney(calculateEditTotals().taxableAmount)}</span>

              <span className="text-slate-500 flex items-center">VAT %:</span>
              <Input type="number" min="0" max="100" step="0.001" className="h-8 text-right" value={editingInvoice?.vatPct || 0} onChange={e => setEditingInvoice({...editingInvoice, vatPct: Number(e.target.value)})} />

              <span className="text-slate-500">VAT:</span>
              <span className="font-semibold text-right">+{formatMoney(calculateEditTotals().vat)}</span>

              <div className="col-span-2 border-t mt-2 pt-2 grid grid-cols-2">
                <span className="text-base font-bold">Net Total:</span>
                <span className="text-base font-bold text-right text-primary-600">{formatMoney(calculateEditTotals().netTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Corrections</Button>
          </div>
        </form>
      </Modal>

      {/* Cheque Modal */}
      <Modal open={modal === 'cheque'} onClose={() => setModal(null)} title={editingCheque ? 'Update Cheque Status' : 'Add Cheque Record'}>
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={submitCheque} className="space-y-4">
          <Input
            label="Cheque NO *"
            required
            value={chequeForm.chequeNumber}
            onChange={e => setChequeForm({...chequeForm, chequeNumber: e.target.value})}
          />
          <Input
            label="Bank Name *"
            required
            value={chequeForm.bankName}
            onChange={e => setChequeForm({...chequeForm, bankName: e.target.value})}
          />
          <div className="grid grid-cols-2 gap-4">
            <DatePicker
              label="Issue Date"
              value={chequeForm.issueDate}
              onChange={val => setChequeForm({...chequeForm, issueDate: val})}
            />
            <DatePicker
              label="Cash Date *"
              required
              value={chequeForm.cashDate}
              onChange={val => setChequeForm({...chequeForm, cashDate: val})}
            />
          </div>
          <Input
            label="Amount *"
            type="number"
            required
            value={chequeForm.amount}
            onChange={e => setChequeForm({...chequeForm, amount: e.target.value})}
          />
          <Select
            label="Status"
            value={chequeForm.status}
            onChange={e => setChequeForm({...chequeForm, status: e.target.value})}
            options={[
              { value: 'ISSUED', label: `Issued (by ${entitySingular.toLowerCase()})` },
              { value: 'COLLECTED', label: 'Collected (at company)' },
              { value: 'DEPOSITED', label: 'Deposited (in bank)' },
              { value: 'CASHED', label: 'Cashed (payment received)' },
              { value: 'BOUNCED', label: 'Bounced' }
            ]}
          />
          <Textarea
            label="Remarks"
            value={chequeForm.remarks}
            onChange={e => setChequeForm({...chequeForm, remarks: e.target.value})}
            placeholder="Add note for status change..."
          />
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editingCheque ? 'Update Cheque' : 'Add Cheque'}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Payment Record Modal */}
      <Modal open={modal === 'edit-payment-record'} onClose={() => setModal(null)} title="Edit Payment Record">
        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>}
        <form onSubmit={updatePaymentRecord} className="space-y-4">
          <Input label="Amount *" type="number" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
          <Select
            label="Method *"
            value={payForm.method}
            onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
            options={[
              { value: 'CASH', label: 'Cash' },
              { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
              { value: 'CHEQUE', label: 'Cheque' }
            ]}
          />
          <DatePicker label="Payment Date" value={payForm.paymentDate} onChange={(val) => setPayForm({ ...payForm, paymentDate: val })} />
          <Textarea label="Remarks" value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Upload Modal */}
      <Modal open={modal === 'bulk-upload'} onClose={() => setModal(null)} title="Bulk Upload Transaction History">
        <div className="space-y-6">
          <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-xl flex items-start gap-3 border border-blue-100 dark:border-blue-800">
            <AlertCircle className="h-5 w-5 text-blue-600 mt-0.5" />
            <div className="text-sm text-blue-800 dark:text-blue-300">
              <p className="font-bold">Instructions:</p>
              <ul className="list-disc ml-4 mt-1 space-y-1">
                <li>Use the official template for best results.</li>
                <li>Dates should be in <b>YYYY-MM-DD</b> format.</li>
                <li>Types allowed: <b>INVOICE</b> or <b>PAYMENT</b>.</li>
                <li>Records will be marked with <b>"old transaction"</b> remark.</li>
              </ul>
            </div>
          </div>

          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={downloadTemplate}>
              <FileDown className="h-4 w-4 mr-2" /> Download Template
            </Button>
          </div>

          <div className="border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
            <input
              type="file"
              id="bulk-file-input"
              className="hidden"
              accept=".xlsx, .xls"
              onChange={(e) => setBulkFile(e.target.files[0])}
            />
            {!bulkFile ? (
              <div className="cursor-pointer" onClick={() => document.getElementById('bulk-file-input').click()}>
                <div className="mx-auto w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                  <FileUp className="h-6 w-6 text-slate-500" />
                </div>
                <p className="text-sm font-medium">Click to select Excel file</p>
                <p className="text-xs text-slate-400 mt-1">.xlsx or .xls files only</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-center gap-2 text-primary-600 font-bold">
                  <FileText className="h-5 w-5" />
                  <span>{bulkFile.name}</span>
                </div>
                <Button variant="ghost" size="sm" className="text-red-500" onClick={() => setBulkFile(null)}>Remove file</Button>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button variant="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button onClick={handleBulkUpload} loading={uploading} disabled={!bulkFile}>
              Start Upload & Process
            </Button>
          </div>
        </div>
      </Modal>

      {/* Credit Limit Warning Modal */}
      <Modal open={modal === 'credit-limit-warning'} onClose={() => setModal(null)} title="Credit Limit Warning">
        <div className="p-4 text-center space-y-4">
          <div className="mx-auto w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center">
            <AlertCircle className="w-8 h-8" />
          </div>
          <p className="font-semibold text-slate-800 text-lg">{entitySingular} Due is above credit limit</p>
          <p className="text-sm text-slate-500">The current outstanding balance exceeds the assigned credit limit. Do you want to proceed with issuing a new invoice?</p>
          <div className="flex gap-3 justify-center pt-4 border-t">
            <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>Cancel</Button>
            <Button className="flex-1 bg-red-600 hover:bg-red-700" onClick={() => setModal('new-invoice')}>
              Proceed
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
