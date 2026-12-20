/**
 * ShadCN-style primitive components (Card, Button, Input, Badge, Modal, Table, etc.)
 * Self-contained — no external UI dependency beyond Tailwind + lucide icons.
 */
import { useEffect, useState, useRef } from 'react';
import { X, Loader2, Calendar, ChevronLeft, ChevronRight, Eye, EyeOff, Search, Check, ChevronDown, Plus } from 'lucide-react';
import { cn, formatDate, toLocalDateString } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { bsToAd, adToBs, nepaliMonths, nepaliYears, getBsMonthInfo } from '@/lib/nepaliDate';
import { api } from '@/api/client';

export const Card = ({ className, children, ...props }) => (
  <div className={cn('card', className)} {...props}>{children}</div>
);

export const CardHeader = ({ title, subtitle, action }) => (
  <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-start sm:justify-between">
    <div>
      <h3 className="font-semibold">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const CardBody = ({ className, children }) => (
  <div className={cn('p-5', className)}>{children}</div>
);

export const Button = ({ variant = 'primary', size = 'md', loading, className, children, ...props }) => {
  const variants = {
    primary: 'btn-primary',
    outline: 'btn-outline',
    danger: 'btn-danger',
    ghost: 'btn hover:bg-slate-100 dark:hover:bg-slate-800',
  };
  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-6 py-3 text-base',
  };
  return (
    <button className={cn(variants[variant], sizes[size], className)} disabled={loading || props.disabled} {...props}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
};

export const Input = ({ label, error, className, ...props }) => {
  const [show, setShow] = useState(false);
  const isPassword = props.type === 'password';
  const type = isPassword ? (show ? 'text' : 'password') : props.type;

  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
      <div className="relative">
        <input
          {...props}
          type={type}
          className={cn('input', isPassword && 'pr-10', error && 'border-red-500', className)}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
            onClick={() => setShow(!show)}
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error && <span className="mt-1 block text-xs text-red-500">{error}</span>}
    </label>
  );
};

export const Select = ({ label, options = [], className, ...props }) => (
  <label className="block">
    {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
    <select className={cn('input', className)} {...props}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  </label>
);

export const SearchableSelect = ({
  label,
  options = [],
  value,
  onChange,
  placeholder = 'Select product...',
  className,
  required,
  selectedLabel,
  allowCustom = true,
  onAddNewProduct
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdCode, setNewProdCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const ref = useRef(null);

  const selectedOption = options.find(o => o && String(o.value) === String(value));
  const activeText = selectedOption ? selectedOption.label : (selectedLabel || (typeof value === 'string' && !value.match(/^[0-9a-fA-F]{24}$/) ? value : ''));
  const displayValue = open ? query : activeText;

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = options.filter(o =>
    !query || (o.label || '').toLowerCase().includes(query.toLowerCase())
  );

  const handleCreateProduct = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();

    if (!newProdCode.trim()) {
      setModalErr('Product Code is required');
      return;
    }
    if (!newProdName.trim()) {
      setModalErr('Product Name is required');
      return;
    }
    setCreating(true);
    setModalErr('');
    try {
      const code = newProdCode.trim();
      const name = newProdName.trim();

      if (onAddNewProduct) {
        const created = await onAddNewProduct({ productName: name, sku: code });
        if (created) {
          onChange({ target: { value: created._id || created.value, label: `${created.productName || created.label}` } });
        }
      } else {
        const { data: res } = await api.post('/inventory', {
          productName: name,
          sku: code,
          costPrice: 0,
          sellingPrice: 0,
          quantity: 0
        });
        const created = res.data?.product || res.data;
        if (created) {
          onChange({ target: { value: created._id, label: created.productName } });
        }
      }
      setShowModal(false);
      setNewProdName('');
      setNewProdCode('');
    } catch (err) {
      setModalErr(err.response?.data?.message || 'Failed to create product');
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <label className="block relative" ref={ref}>
        {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
        <div className="relative">
          <input
            type="text"
            required={required}
            placeholder={placeholder}
            value={displayValue}
            onFocus={() => {
              setOpen(true);
              setQuery(activeText);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            className={cn(
              'input pr-8 text-sm bg-white dark:bg-slate-900',
              className
            )}
          />
          <ChevronDown
            className={cn(
              'absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none transition-transform',
              open && 'rotate-180'
            )}
          />
        </div>

        {open && (
          <div className="absolute z-[9999] left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-1.5 max-h-60 overflow-y-auto flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
            {filteredOptions.length === 0 ? (
              <div className="p-3 text-xs text-slate-400 text-center">No matching products</div>
            ) : (
              filteredOptions.map((o) => (
                <div
                  key={o.value}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange({ target: { value: o.value, label: o.label } });
                    setOpen(false);
                    setQuery('');
                  }}
                  className={cn(
                    'p-2.5 text-xs rounded-lg cursor-pointer transition flex items-center justify-between hover:bg-primary-50 dark:hover:bg-primary-900/20 hover:text-primary-600',
                    String(o.value) === String(value) && 'bg-primary-50 text-primary-600 font-bold dark:bg-primary-900/30'
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {String(o.value) === String(value) && <Check className="h-3.5 w-3.5 shrink-0 ml-2" />}
                </div>
              ))
            )}

            {allowCustom && (
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  setNewProdName(query.trim());
                  setNewProdCode('');
                  setModalErr('');
                  setShowModal(true);
                  setOpen(false);
                  setQuery('');
                }}
                className="p-2.5 text-xs font-bold text-primary-600 bg-primary-50/80 hover:bg-primary-100 dark:bg-primary-900/30 rounded-lg cursor-pointer flex items-center gap-1.5 transition"
              >
                <Plus className="h-4 w-4 shrink-0 text-primary-600" />
                <span>+ Add New Product</span>
              </div>
            )}
          </div>
        )}
      </label>

      {/* Quick Add Product Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs" onClick={(e) => e.stopPropagation()}>
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 animate-in fade-in zoom-in duration-150" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="h-5 w-5 text-primary-600" /> Add New Product
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modalErr && <div className="p-3 bg-red-50 text-red-600 rounded-lg text-xs font-semibold">{modalErr}</div>}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Product Code *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. PRD-001 or SKU Code"
                  value={newProdCode}
                  onChange={(e) => setNewProdCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      handleCreateProduct(e);
                    }
                  }}
                  className="input w-full h-10 text-sm"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Conditioner 200ml"
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      handleCreateProduct(e);
                    }
                  }}
                  className="input w-full h-10 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn btn-outline px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={handleCreateProduct}
                  className="btn btn-primary px-5 py-2 text-sm flex items-center gap-2"
                >
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const Textarea = ({ label, className, ...props }) => (
  <label className="block">
    {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
    <textarea className={cn('input min-h-[80px]', className)} {...props} />
  </label>
);

export const DatePicker = ({ label, value, onChange, className, position = 'bottom', ...props }) => {
  const { user } = useAuth();
  const format = user?.company?.settings?.dateFormat || 'AD';
  const [show, setShow] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const [typedValue, setTypedValue] = useState(''); // Buffer for manual typing
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const fn = (e) => {
        if (containerRef.current && !containerRef.current.contains(e.target)) {
            setShow(false);
        }
    };
    if (show) {
        document.addEventListener('mousedown', fn);
        if (inputRef.current) {
            const rect = inputRef.current.getBoundingClientRect();
            setCoords({
                top: rect.top,
                left: rect.left,
                height: rect.height,
                width: rect.width
            });
        }
    }
    return () => document.removeEventListener('mousedown', fn);
  }, [show]);

  const handleChange = (e) => {
    const val = e.target.value;
    setTypedValue(val);

    if (format === 'BS') {
      // Only attempt conversion if it looks like a full date (YYYY-MM-DD)
      if (val.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
        try {
          const ad = bsToAd(val);
          if (!isNaN(ad.getTime())) {
            onChange(toLocalDateString(ad));
          }
        } catch (e) {}
      }
    } else {
      onChange(val);
    }
  };

  const displayValue = show && typedValue !== ''
    ? typedValue
    : (format === 'BS' ? (value ? (adToBs(value)?.formatted || '') : '') : (value || ''));

  return (
    <div className="relative" ref={containerRef}>
      <label className="block">
        {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
        <div className="relative">
          <input
            ref={inputRef}
            type={format === 'BS' ? 'text' : 'date'}
            placeholder={format === 'BS' ? 'YYYY-MM-DD (BS)' : ''}
            className={cn('input pr-10', className)}
            value={displayValue}
            onChange={handleChange}
            onFocus={() => {
                setShow(true);
                if (format === 'BS') {
                    setTypedValue(adToBs(value)?.formatted || '');
                }
            }}
            {...props}
          />
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary-500"
            onClick={() => setShow(!show)}
          >
            <Calendar className="h-4 w-4" />
          </button>
        </div>
      </label>

      {format === 'BS' && show && (
        <div
          className={cn(
            "fixed z-[10000] origin-top-left rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 w-72 animate-in fade-in zoom-in duration-150",
          )}
          style={{
            top: position.includes('top')
                ? `${coords.top - 320}px`
                : `${coords.top + coords.height + 8}px`,
            left: position.includes('right')
                ? `${coords.left + coords.width - 288}px`
                : `${coords.left}px`
          }}
        >
          <BSCalendarInternal value={value} onSelect={(val) => {
              onChange(val);
              setShow(false);
              setTypedValue('');
          }} />
        </div>
      )}
    </div>
  );
};

const BSCalendarInternal = ({ value, onSelect }) => {
  const [view, setView] = useState(() => {
    const d = adToBs(value || new Date());
    return { year: d?.year || 2081, month: d?.month || 1 };
  });

  const info = getBsMonthInfo(view.year, view.month);
  if (!info) return <div className="text-xs text-red-500">Calendar Error</div>;

  const days = [];
  for (let i = 0; i < info.startDayOfWeek; i++) days.push(null);
  for (let i = 1; i <= info.daysInMonth; i++) days.push(i);

  const nav = (dir) => {
    let { year, month } = view;
    month += dir;
    if (month > 12) { month = 1; year++; }
    if (month < 1) { month = 12; year--; }
    if (nepaliYears.includes(year)) setView({ year, month });
  };

  const selectedBs = adToBs(value)?.formatted;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => nav(-1)} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex gap-2 font-bold text-slate-900 dark:text-white">
          <select
            className="bg-transparent outline-none cursor-pointer"
            value={view.month}
            onChange={(e) => setView({ ...view, month: Number(e.target.value) })}
          >
            {nepaliMonths.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select
            className="bg-transparent outline-none cursor-pointer"
            value={view.year}
            onChange={(e) => setView({ ...view, year: Number(e.target.value) })}
          >
            {nepaliYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <button type="button" onClick={() => nav(1)} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => (
          <div key={d} className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{d}</div>
        ))}
        {days.map((day, i) => {
          const currentBs = day ? `${view.year}-${String(view.month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
          const isSelected = day && selectedBs === currentBs;
          return (
            <button
              key={i}
              type="button"
              disabled={!day}
              onClick={() => {
                const ad = bsToAd(currentBs);
                // Fix: Use localized date string to prevent one-day shift due to timezone differences
                onSelect(toLocalDateString(ad));
              }}
              className={cn(
                "h-8 w-8 rounded-lg text-sm font-medium transition-all",
                !day ? "invisible" : "hover:bg-primary-100 hover:text-primary-700 dark:hover:bg-primary-900/40 dark:text-slate-300",
                isSelected ? "bg-primary-600 text-white shadow-lg shadow-primary-200 dark:shadow-none" : "text-slate-600 dark:text-slate-400"
              )}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const MonthPicker = ({ label, value, onChange, className, max }) => {
  const { user } = useAuth();
  const format = user?.company?.settings?.dateFormat || 'AD';

  if (format !== 'BS') {
    return (
      <label className="block">
        {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
        <input type="month" className={cn('input', className)} value={value} onChange={e => onChange(e.target.value)} max={max} />
      </label>
    );
  }

  // BS Mode: UI shows BS and state becomes BS YYYY-MM
  const [bsY, bsM] = (value && value.includes('-') && value.length === 7)
    ? value.split('-')
    : [String(adToBs(new Date())?.year || 2081), String(adToBs(new Date())?.month || 1).padStart(2, '0')];

  const handleSelect = (y, m) => {
    const selectedMonth = `${y}-${String(m).padStart(2, '0')}`;
    const currentBs = adToBs(new Date());
    const currentMonthStr = `${currentBs.year}-${String(currentBs.month).padStart(2, '0')}`;

    if (max && selectedMonth > currentMonthStr) return; // Simple BS string comparison for future check
    onChange(selectedMonth);
  };

  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-sm font-medium">{label}</span>}
      <div className="flex gap-2">
        <select className="input flex-1" value={bsY} onChange={e => handleSelect(e.target.value, bsM)}>
          {nepaliYears.map(year => <option key={year} value={year}>{year}</option>)}
        </select>
        <select className="input flex-1" value={bsM} onChange={e => handleSelect(bsY, e.target.value)}>
          {nepaliMonths.map((name, idx) => (
            <option key={idx} value={String(idx + 1).padStart(2, '0')}>{name}</option>
          ))}
        </select>
      </div>
    </label>
  );
};

export const Badge = ({ color = 'blue', children }) => {
  const colors = {
    blue: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    yellow: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    gray: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    orange: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    purple: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  };
  return <span className={cn('badge px-2 py-0.5 rounded text-[10px] font-bold uppercase', colors[color] || colors.blue)}>{children}</span>;
};

export const Modal = ({ open, onClose, title, children, wide }) => {
  useEffect(() => {
    const fn = (e) => e.key === 'Escape' && onClose();
    if (open) {
      window.addEventListener('keydown', fn);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', fn);
      document.body.style.overflow = 'unset';
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 print:static print:bg-transparent animate-in fade-in duration-200" onClick={onClose} role="dialog">
      <div
        className={cn(
          'card flex max-h-[95vh] w-full flex-col overflow-visible rounded-b-none sm:rounded-xl shadow-2xl print:max-h-none print:overflow-visible print:shadow-none print:border-none animate-in zoom-in-95 slide-in-from-bottom-10 duration-200',
          wide ? 'max-w-[95vw] lg:max-w-7xl' : 'max-w-lg'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="text-lg font-bold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-2 transition hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-800 min-h-[400px]">
          {children}
        </div>
      </div>
    </div>
  );
};

export const Table = ({ columns, data, empty = 'No records found', renderRow, mobileRender }) => (
  <div className="overflow-x-auto">
    <table className="hidden w-full sm:table">
      <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60">
        <tr>{columns.map((c) => <th key={c} className="table-th">{c}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {data.length === 0 ? (
          <tr><td colSpan={columns.length} className="px-4 py-10 text-center text-sm text-slate-400">{empty}</td></tr>
        ) : data.map(renderRow)}
      </tbody>
    </table>
    <div className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
      {data.length === 0 ? (
        <div className="px-4 py-10 text-center text-sm text-slate-400">{empty}</div>
      ) : (
        data.map((item, idx) => (mobileRender ? mobileRender(item, idx) : renderRow(item, idx)))
      )}
    </div>
  </div>
);

export const StatCard = ({ icon: Icon, label, value, sub, color = 'blue' }) => {
  const colors = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
    green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
    purple: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400',
    orange: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
    red: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  };
  return (
    <Card className="p-5">
      <div className="flex items-center gap-4">
        <div className={cn('rounded-xl p-3', colors[color])}>
          <Icon className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="truncate text-2xl font-bold">{value}</p>
          {sub && <p className="text-xs text-slate-400">{sub}</p>}
        </div>
      </div>
    </Card>
  );
};

export const Spinner = ({ className }) => (
  <div className="flex items-center justify-center p-10">
    <Loader2 className={cn('h-8 w-8 animate-spin text-primary-600', className)} />
  </div>
);

export const Pagination = ({ pagination, onPage }) => {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div className="flex flex-col items-center justify-between gap-3 px-5 py-3 text-sm sm:flex-row">
      <span className="text-slate-500">
        Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
      </span>
      <div className="flex w-full gap-2 sm:w-auto">
        <Button variant="outline" className="flex-1 sm:flex-none" disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>Prev</Button>
        <Button variant="outline" className="flex-1 sm:flex-none" disabled={pagination.page >= pagination.totalPages} onClick={() => onPage(pagination.page + 1)}>Next</Button>
      </div>
    </div>
  );
};

export const EmptyState = ({ icon: Icon, title, subtitle }) => (
  <div className="flex flex-col items-center justify-center py-16 text-center">
    {Icon && <Icon className="mb-3 h-10 w-10 text-slate-300" />}
    <p className="font-medium text-slate-600 dark:text-slate-300">{title}</p>
    {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
  </div>
);

export const Checkbox = ({ label, checked, onChange, className }) => (
  <label className={cn('flex cursor-pointer items-center gap-2', className)}>
    <input
      type="checkbox"
      className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
      checked={checked}
      onChange={onChange}
    />
    {label && <span className="text-sm font-medium">{label}</span>}
  </label>
);
