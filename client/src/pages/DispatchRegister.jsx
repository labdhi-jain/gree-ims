import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DateInput from '../components/DateInput';
import DateSortButton from '../components/DateSortButton';
import SearchableSelect from '../components/SearchableSelect';
import Pagination from '../components/Pagination';
import DispatchImportModal, { downloadDispatchDemoTemplate } from '../components/DispatchImportModal';
import { fmtDate } from '../utils/date';
import { handleFormKeyDown } from '../utils/formKeyboard';
import { hasImsAccess, canDispatchEdit, canDispatchDelete, formatWhatsappMessage } from '../utils/erpAccess';

const todayISO = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const emptyForm = (defaultTransport = '') => ({
  dispatch_date: todayISO(),
  transport: defaultTransport,
  customer_name: '',
  weight: '',
  lr_number: '',
  destination: '',
  invoice_number: '',
  lot_boxes: '',
});

export default function DispatchRegister() {
  const { user, workspaceMode } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canEdit = canDispatchEdit(user);
  const canDelete = canDispatchDelete(user);
  const canViewIms = hasImsAccess(user);

  const quickFormRef = useRef(null);
  const editFormRef = useRef(null);

  const [transporters, setTransporters] = useState([]);
  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [pendingInvoices, setPendingInvoices] = useState([]);
  const [matchedOrderHint, setMatchedOrderHint] = useState(null);
  const [inspectingOrder, setInspectingOrder] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [masterTotal, setMasterTotal] = useState(0);
  const [byTransport, setByTransport] = useState({});
  const [loading, setLoading] = useState(true);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState('All');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [missingLr, setMissingLr] = useState(false);
  const [missingInvoice, setMissingInvoice] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);

  // Quick Entry Form
  const [form, setForm] = useState(() => emptyForm(''));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [toast, setToast] = useState('');

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [exporting, setExporting] = useState(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 3000);
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const [tRes, cRes, pRes] = await Promise.all([
        api.get('/dispatch/transporters'),
        api.get('/dispatch/customers-suggest'),
        api.get('/dispatch/pending-invoices'),
      ]);
      const list = tRes.data || [];
      setTransporters(list);
      setCustomerSuggestions(cRes.data || []);
      setPendingInvoices(pRes.data || []);
    } catch {
      // ignore meta errors cleanly
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const applyOrderPrefill = useCallback((ord) => {
    if (!ord) return;
    setForm((f) => ({
      ...f,
      dispatch_date: ord.material_out_date || f.dispatch_date || todayISO(),
      customer_name: ord.customer_name || f.customer_name,
      destination: ord.destination || f.destination,
      invoice_number: ord.invoice_number || f.invoice_number,
      lot_boxes: ord.lot_boxes ? String(ord.lot_boxes) : f.lot_boxes,
    }));
    setMatchedOrderHint(ord);
    setTimeout(() => {
      const transportBtn = quickFormRef.current?.querySelector('button[aria-haspopup], button');
      // Focus Transport SearchableSelect button inside quick entry form if present
      const selectButtons = quickFormRef.current?.querySelectorAll('button[type="button"]');
      if (selectButtons && selectButtons.length > 0) {
        selectButtons[0].focus();
      } else if (transportBtn) {
        transportBtn.focus();
      }
    }, 50);
  }, []);

  const lookupInvoiceAndPrefill = useCallback(async (invoiceVal, { forceOverwrite = false } = {}) => {
    const clean = String(invoiceVal || '').trim();
    if (!clean) {
      setMatchedOrderHint(null);
      return;
    }
    try {
      const res = await api.get('/dispatch/lookup-invoice', { params: { invoice_number: clean } });
      if (res.data?.found && res.data.order) {
        const ord = res.data.order;
        setMatchedOrderHint(ord);
        setForm((f) => ({
          ...f,
          invoice_number: ord.invoice_number || clean,
          dispatch_date: forceOverwrite ? (ord.material_out_date || f.dispatch_date) : (f.customer_name ? f.dispatch_date : (ord.material_out_date || f.dispatch_date)),
          customer_name: forceOverwrite || !f.customer_name.trim() ? (ord.customer_name || f.customer_name) : f.customer_name,
          destination: forceOverwrite || !f.destination.trim() ? (ord.destination || f.destination) : f.destination,
          lot_boxes: forceOverwrite || !String(f.lot_boxes || '').trim() ? (ord.lot_boxes ? String(ord.lot_boxes) : f.lot_boxes) : f.lot_boxes,
        }));
      } else {
        setMatchedOrderHint(null);
      }
    } catch {
      // ignore lookup failures
    }
  }, []);

  useEffect(() => {
    const invParam = searchParams.get('invoice');
    if (invParam && canEdit) {
      setForm((f) => ({ ...f, invoice_number: invParam }));
      lookupInvoiceAndPrefill(invParam, { forceOverwrite: true });
      const next = new URLSearchParams(searchParams);
      next.delete('invoice');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, canEdit, lookupInvoiceAndPrefill]);

  const openLinkedOrderModal = async (invoiceNumber) => {
    if (!invoiceNumber) return;
    setInspectLoading(true);
    setInspectingOrder({ invoice_number: invoiceNumber });
    try {
      const res = await api.get('/dispatch/lookup-invoice', { params: { invoice_number: invoiceNumber } });
      if (res.data?.found) {
        setInspectingOrder({ ...res.data.order, existingDispatches: res.data.existingDispatches || [] });
      } else {
        setInspectingOrder({ notFound: true, invoice_number: invoiceNumber });
      }
    } catch {
      setInspectingOrder({ notFound: true, invoice_number: invoiceNumber });
    } finally {
      setInspectLoading(false);
    }
  };

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        transport: activeTab,
        sort_order: sortOrder,
        page,
        limit,
      };
      if (search.trim()) params.search = search.trim();
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (missingLr) params.missing_lr = 'true';
      if (missingInvoice) params.missing_invoice = 'true';

      const res = await api.get('/dispatch/entries', { params });
      setEntries(res.data?.data || []);
      setTotal(res.data?.total || 0);
      setMasterTotal(res.data?.masterTotal || 0);
      setByTransport(res.data?.byTransport || {});
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, fromDate, toDate, missingLr, missingInvoice, sortOrder, page, limit]);

  useEffect(() => {
    const timer = setTimeout(fetchEntries, 180);
    return () => clearTimeout(timer);
  }, [fetchEntries]);

  // Esc closes edit / delete modals
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (inspectingOrder) {
          setInspectingOrder(null);
        } else if (deleteTarget) {
          setDeleteTarget(null);
        } else if (editingEntry) {
          setEditingEntry(null);
          setEditError('');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingEntry, deleteTarget, inspectingOrder]);

  const activeTransporters = useMemo(
    () => transporters.filter((t) => t.is_active !== false),
    [transporters]
  );

  const transportOptions = useMemo(() => {
    const base = activeTransporters.map((t) => ({ value: t.name, label: t.name }));
    // Keep current tab/edit transport selectable even if inactive or custom
    const extraNames = new Set(base.map((o) => o.value.toLowerCase()));
    if (form.transport && !extraNames.has(form.transport.toLowerCase())) {
      base.push({ value: form.transport, label: form.transport });
    }
    return base;
  }, [activeTransporters, form.transport]);

  const editTransportOptions = useMemo(() => {
    const base = activeTransporters.map((t) => ({ value: t.name, label: t.name }));
    if (
      editingEntry?.transport &&
      !base.some((o) => o.value.toLowerCase() === editingEntry.transport.toLowerCase())
    ) {
      base.push({ value: editingEntry.transport, label: editingEntry.transport });
    }
    return base;
  }, [activeTransporters, editingEntry]);

  // Tabs list: Master (All) + only active transporters enabled to show on Home Tab
  const tabItems = useMemo(() => {
    return transporters
      .filter((t) => t.is_active !== false && t.show_on_home !== false)
      .map((t) => ({ name: t.name, count: byTransport[t.name] || 0 }));
  }, [transporters, byTransport]);

  const hasActiveFilters = Boolean(
    search.trim() || fromDate || toDate || missingLr || missingInvoice || activeTab !== 'All'
  );

  const clearFilters = () => {
    setActiveTab('All');
    setSearch('');
    setFromDate('');
    setToDate('');
    setMissingLr(false);
    setMissingInvoice(false);
    setPage(1);
  };

  const handleQuickCreate = async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    setFormError('');

    if (!form.dispatch_date) {
      setFormError('Dispatch Date is required.');
      return;
    }
    if (!form.transport) {
      setFormError('Please select a Transport.');
      return;
    }
    if (!form.customer_name.trim()) {
      setFormError('Customer Name is required.');
      return;
    }

    setSaving(true);
    try {
      await api.post('/dispatch/entries', form);
      const keepTransport = activeTab !== 'All' ? activeTab : form.transport;
      setForm(emptyForm(keepTransport));
      setMatchedOrderHint(null);
      showToast('Dispatch entry added');
      fetchEntries();
      loadMeta();
      // Refocus first field cleanly
      const firstInput = quickFormRef.current?.querySelector('input:not([type="hidden"])');
      if (firstInput) firstInput.focus();
    } catch (err) {
      setFormError(
        err.response?.data?.error?.message ||
          err.response?.data?.error ||
          'Failed to save dispatch entry'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingEntry || !canEdit) return;
    setEditError('');

    if (!editingEntry.dispatch_date || !editingEntry.transport || !editingEntry.customer_name?.trim()) {
      setEditError('Date, Transport, and Customer Name are required.');
      return;
    }

    setEditSaving(true);
    try {
      await api.put(`/dispatch/entries/${editingEntry.id}`, editingEntry);
      setEditingEntry(null);
      showToast('Dispatch entry updated');
      fetchEntries();
      loadMeta();
    } catch (err) {
      setEditError(
        err.response?.data?.error?.message ||
          err.response?.data?.error ||
          'Failed to update dispatch entry'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/dispatch/entries/${deleteTarget.id}`);
      setDeleteTarget(null);
      showToast('Dispatch entry deleted');
      fetchEntries();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to delete entry');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyMessage = async (entry) => {
    const msg = formatWhatsappMessage(entry);
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(entry.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === entry.id ? null : prev));
      }, 2000);
    } catch {
      showToast('Could not copy to clipboard');
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const params = {
        transport: activeTab,
        sort_order: sortOrder,
        page: 1,
        limit: 10000,
      };
      if (search.trim()) params.search = search.trim();
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (missingLr) params.missing_lr = 'true';
      if (missingInvoice) params.missing_invoice = 'true';

      const res = await api.get('/dispatch/entries', { params });
      const rows = res.data?.data || [];
      if (rows.length === 0) {
        showToast('No entries to export');
        return;
      }

      const data = rows.map((r) => ({
        Date: fmtDate(r.dispatch_date),
        'Customer Name': r.customer_name || '',
        Weight: r.weight || '',
        'LR No.': r.lr_number || '',
        Destination: r.destination || '',
        Transport: r.transport || '',
        'Invoice No.': r.invoice_number || '',
        'Lot / Boxes': r.lot_boxes || '',
        'Entry Date': fmtDate(r.entry_date || r.created_at),
      }));

      const ws = XLSX.utils.json_to_sheet(data);
      ws['!cols'] = [
        { wch: 13 },
        { wch: 28 },
        { wch: 12 },
        { wch: 15 },
        { wch: 18 },
        { wch: 16 },
        { wch: 16 },
        { wch: 14 },
        { wch: 13 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, activeTab === 'All' ? 'Master' : activeTab.slice(0, 31));
      const slug = activeTab === 'All' ? 'master' : activeTab.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      XLSX.writeFile(wb, `dispatch-${slug}-${todayISO()}.xlsx`);
    } catch {
      showToast('Failed to export Excel');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium">
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Dispatch Register</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Track daily dispatches across transporters, LR numbers, and customer WhatsApp updates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => downloadDispatchDemoTemplate(activeTransporters)}
                className="px-3 py-2 text-xs sm:text-sm font-medium border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 rounded-md transition-colors cursor-pointer"
              >
                Demo Excel
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="px-3 py-2 text-xs sm:text-sm font-medium border border-blue-600 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
              >
                Import Excel
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting}
            className="px-3 py-2 text-xs sm:text-sm font-medium border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 rounded-md transition-colors cursor-pointer disabled:opacity-50"
          >
            {exporting ? 'Exporting...' : 'Export Excel'}
          </button>
        </div>
      </div>

      {/* Pending Material Out Invoices Queue */}
      {canEdit && pendingInvoices.length > 0 && (
        <div className="bg-blue-50/80 border border-blue-200 rounded-lg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="text-xs font-semibold text-blue-900">
              Pending Material Out Invoices ({pendingInvoices.length}) — click one to auto-fill Dispatch Entry
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/dispatch/pending')}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                View Pending Table &rarr;
              </button>
              <span className="text-[11px] text-blue-600 hidden sm:inline">Synced via Invoice No.</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
            {pendingInvoices.map((inv) => (
              <button
                key={`${inv.workspace}-${inv.order_id}`}
                type="button"
                onClick={() => applyOrderPrefill(inv)}
                className={`px-2.5 py-1.5 rounded-md text-xs border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  form.invoice_number && form.invoice_number.trim().toLowerCase() === inv.invoice_number.toLowerCase()
                    ? 'bg-blue-700 text-white border-blue-700 font-semibold'
                    : 'bg-white text-gray-800 border-blue-200 hover:border-blue-400 hover:bg-blue-100/50'
                }`}
                title={`${inv.mo_number || ''} • Order: ${inv.order_no || '-'} • ${fmtDate(inv.material_out_date)}`}
              >
                <span className="font-semibold">{inv.invoice_number}</span>
                <span className="opacity-75">&bull;</span>
                <span className="truncate max-w-[160px]">{inv.customer_name}</span>
                {inv.lot_boxes ? (
                  <span className="text-[10px] opacity-80">({inv.lot_boxes} Box)</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Entry Card */}
      {canEdit && (
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-gray-800">New Dispatch Entry</h3>
            <div className="hidden md:flex items-center gap-3 text-[11px] text-gray-400">
              <span><kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-gray-600">Enter</kbd> next field</span>
              <span><kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-gray-600">Enter &times;2</kbd> dropdown</span>
              <span><kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-200 rounded text-gray-600">Shift+Enter</kbd> save</span>
            </div>
          </div>

          {formError && (
            <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-red-700 rounded text-xs">
              {formError}
            </div>
          )}

          <form
            ref={quickFormRef}
            onSubmit={handleQuickCreate}
            onKeyDown={(e) => handleFormKeyDown(e, { formRef: quickFormRef })}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Dispatch Date <span className="text-red-500">*</span>
                </label>
                <DateInput
                  value={form.dispatch_date}
                  onChange={(e) => setForm((f) => ({ ...f, dispatch_date: e.target.value }))}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Transport <span className="text-red-500">*</span>
                </label>
                <SearchableSelect
                  options={transportOptions}
                  value={form.transport}
                  onChange={(val) => setForm((f) => ({ ...f, transport: val }))}
                  placeholder="Select transport..."
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Customer Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  list="dispatch-customer-datalist"
                  value={form.customer_name}
                  onChange={(e) => setForm((f) => ({ ...f, customer_name: e.target.value }))}
                  placeholder="Type or select customer name..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                  required
                />
                <datalist id="dispatch-customer-datalist">
                  {customerSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Weight (kg)</label>
                <input
                  type="text"
                  value={form.weight}
                  onChange={(e) => setForm((f) => ({ ...f, weight: e.target.value }))}
                  placeholder="e.g. 25.5"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">LR No.</label>
                <input
                  type="text"
                  value={form.lr_number}
                  onChange={(e) => setForm((f) => ({ ...f, lr_number: e.target.value }))}
                  placeholder="Leave blank if pending"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Destination</label>
                <input
                  type="text"
                  value={form.destination}
                  onChange={(e) => setForm((f) => ({ ...f, destination: e.target.value }))}
                  placeholder="City / town"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Invoice No.
                  {matchedOrderHint && (
                    <span className="ml-1.5 text-[10px] font-semibold text-green-700 bg-green-100 px-1.5 py-0.5 rounded">
                      Linked: {matchedOrderHint.mo_number || matchedOrderHint.order_no}
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={form.invoice_number}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, invoice_number: e.target.value }));
                    if (matchedOrderHint) setMatchedOrderHint(null);
                  }}
                  onBlur={(e) => lookupInvoiceAndPrefill(e.target.value)}
                  placeholder="e.g. GREE/26-27/001"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Lot / Boxes</label>
                <input
                  type="text"
                  value={form.lot_boxes}
                  onChange={(e) => setForm((f) => ({ ...f, lot_boxes: e.target.value }))}
                  placeholder="e.g. 4"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:border-yellow-500"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3 flex items-end justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForm(emptyForm(activeTab !== 'All' ? activeTab : ''));
                    setMatchedOrderHint(null);
                    setFormError('');
                  }}
                  className="px-4 py-2 text-sm font-medium border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 rounded-md transition-colors cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Entry'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Transporter Tabs */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="flex items-center gap-1 overflow-x-auto px-3 pt-2.5 border-b border-gray-200">
          <button
            type="button"
            onClick={() => {
              setActiveTab('All');
              setPage(1);
            }}
            className={`px-3 py-2 text-xs sm:text-sm font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'All'
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <span>Master (All)</span>
            <span
              className={`px-1.5 py-0.5 text-[11px] rounded-full ${
                activeTab === 'All' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {masterTotal}
            </span>
          </button>

          {tabItems.map((tab) => {
            const selected = activeTab === tab.name;
            return (
              <button
                key={tab.name}
                type="button"
                onClick={() => {
                  setActiveTab(tab.name);
                  setPage(1);
                  setForm((f) => ({ ...f, transport: f.transport || tab.name }));
                }}
                className={`px-3 py-2 text-xs sm:text-sm font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  selected
                    ? 'border-blue-700 text-blue-800'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <span>{tab.name}</span>
                <span
                  className={`px-1.5 py-0.5 text-[11px] rounded-full ${
                    selected ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter Bar */}
        <div className="p-3 bg-gray-50/70 border-b border-gray-200 flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search customer, LR, invoice, destination..."
            className="w-full sm:w-64 px-3 py-2 border border-gray-300 bg-white rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
          />

          <div className="w-36">
            <DateInput
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              placeholder="From date"
            />
          </div>

          <div className="w-36">
            <DateInput
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              placeholder="To date"
            />
          </div>

          <DateSortButton
            sortOrder={sortOrder}
            onToggle={() => {
              setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'));
              setPage(1);
            }}
          />

          <button
            type="button"
            onClick={() => {
              setMissingLr((v) => !v);
              setPage(1);
            }}
            className={`px-3 py-2 text-xs sm:text-sm rounded-md border font-medium transition-colors cursor-pointer ${
              missingLr
                ? 'bg-amber-100 border-amber-400 text-amber-900'
                : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}
          >
            Missing LR
          </button>

          <button
            type="button"
            onClick={() => {
              setMissingInvoice((v) => !v);
              setPage(1);
            }}
            className={`px-3 py-2 text-xs sm:text-sm rounded-md border font-medium transition-colors cursor-pointer ${
              missingInvoice
                ? 'bg-amber-100 border-amber-400 text-amber-900'
                : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}
          >
            Missing Invoice
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              title="Clear all filters"
              className="px-2.5 py-2 text-xs sm:text-sm rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <span>&times;</span>
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer Name</th>
                <th className="px-4 py-3">Weight</th>
                <th className="px-4 py-3">LR No.</th>
                <th className="px-4 py-3">Destination</th>
                <th className="px-4 py-3">Transport</th>
                <th className="px-4 py-3">Invoice No.</th>
                <th className="px-4 py-3">Lot</th>
                <th className="px-4 py-3">Entry Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-gray-400">
                    Loading dispatches...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-gray-400">
                    No dispatch entries found. {canEdit ? 'Add a new entry above or import your Excel workbook.' : ''}
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-gray-50/80">
                    <td className="px-4 py-3 whitespace-nowrap text-gray-700 font-medium">
                      {fmtDate(entry.dispatch_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {entry.customer_name}
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                      {entry.weight || <span className="text-gray-300">&mdash;</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {entry.lr_number ? (
                        <span className="font-mono text-xs text-gray-800">{entry.lr_number}</span>
                      ) : (
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {entry.destination || <span className="text-gray-300">&mdash;</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        {entry.transport}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {entry.invoice_number ? (
                        <div>
                          <div className="text-gray-800 font-medium">{entry.invoice_number}</div>
                          {entry.linked_order && (
                            <button
                              type="button"
                              onClick={() => openLinkedOrderModal(entry.invoice_number)}
                              className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 cursor-pointer"
                              title="View linked Material Out order details"
                            >
                              {entry.linked_order.mo_number || 'MO Linked'}
                              {entry.linked_order.order_no ? ` • Ord: ${entry.linked_order.order_no}` : ''}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                      {entry.lot_boxes || <span className="text-gray-300">&mdash;</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-400">
                      {fmtDate(entry.entry_date || entry.created_at)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(entry)}
                        className="text-xs font-medium text-green-700 hover:underline cursor-pointer"
                      >
                        {copiedId === entry.id ? 'Copied!' : 'Copy Msg'}
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditError('');
                            setEditingEntry({
                              ...entry,
                              dispatch_date: entry.dispatch_date
                                ? String(entry.dispatch_date).slice(0, 10)
                                : todayISO(),
                              weight: entry.weight || '',
                              lr_number: entry.lr_number || '',
                              destination: entry.destination || '',
                              invoice_number: entry.invoice_number || '',
                              lot_boxes: entry.lot_boxes || '',
                            });
                          }}
                          className="text-xs font-medium text-yellow-600 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(entry)}
                          className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-gray-200">
          {loading ? (
            <div className="p-6 text-center text-gray-400 text-sm">Loading dispatches...</div>
          ) : entries.length === 0 ? (
            <div className="p-6 text-center text-gray-400 text-sm">No dispatch entries found.</div>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-gray-900 text-sm">{entry.customer_name}</div>
                    <div className="text-xs text-gray-500">
                      {fmtDate(entry.dispatch_date)} {entry.destination ? `• ${entry.destination}` : ''}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    {entry.transport}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-600">
                  <div>LR: <span className="font-medium text-gray-800">{entry.lr_number || 'Pending'}</span></div>
                  <div>
                    Invoice:{' '}
                    <span className="font-medium text-gray-800">{entry.invoice_number || 'Pending'}</span>
                    {entry.linked_order && (
                      <button
                        type="button"
                        onClick={() => openLinkedOrderModal(entry.invoice_number)}
                        className="ml-1.5 px-1.5 py-0.5 text-[10px] font-semibold rounded bg-green-50 text-green-700 border border-green-200"
                      >
                        {entry.linked_order.mo_number || 'MO'}
                      </button>
                    )}
                  </div>
                  <div>Weight: <span className="text-gray-800">{entry.weight || '—'}</span></div>
                  <div>Lot: <span className="text-gray-800">{entry.lot_boxes || '—'}</span></div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopyMessage(entry)}
                    className="text-xs font-medium text-green-700 hover:underline"
                  >
                    {copiedId === entry.id ? 'Copied!' : 'Copy Msg'}
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditError('');
                        setEditingEntry({
                          ...entry,
                          dispatch_date: entry.dispatch_date
                            ? String(entry.dispatch_date).slice(0, 10)
                            : todayISO(),
                          weight: entry.weight || '',
                          lr_number: entry.lr_number || '',
                          destination: entry.destination || '',
                          invoice_number: entry.invoice_number || '',
                          lot_boxes: entry.lot_boxes || '',
                        });
                      }}
                      className="text-xs font-medium text-yellow-600 hover:underline"
                    >
                      Edit
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(entry)}
                      className="text-xs font-medium text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-3 border-t border-gray-100">
          <Pagination
            page={page}
            total={total}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={(n) => {
              setLimit(n);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* Edit Entry Modal */}
      {editingEntry && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-800">Edit Dispatch Entry</h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none"
              >
                &times;
              </button>
            </div>

            {editError && (
              <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-red-700 rounded text-xs">
                {editError}
              </div>
            )}

            <form
              ref={editFormRef}
              onSubmit={handleSaveEdit}
              onKeyDown={(e) => handleFormKeyDown(e, { formRef: editFormRef })}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Dispatch Date <span className="text-red-500">*</span>
                  </label>
                  <DateInput
                    value={editingEntry.dispatch_date}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, dispatch_date: e.target.value }))
                    }
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Transport <span className="text-red-500">*</span>
                  </label>
                  <SearchableSelect
                    options={editTransportOptions}
                    value={editingEntry.transport}
                    onChange={(val) => setEditingEntry((prev) => ({ ...prev, transport: val }))}
                    placeholder="Select transport..."
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Customer Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    list="dispatch-customer-datalist"
                    value={editingEntry.customer_name}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, customer_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Weight</label>
                  <input
                    type="text"
                    value={editingEntry.weight}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, weight: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">LR No.</label>
                  <input
                    type="text"
                    value={editingEntry.lr_number}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, lr_number: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Destination</label>
                  <input
                    type="text"
                    value={editingEntry.destination}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, destination: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Invoice No.</label>
                  <input
                    type="text"
                    value={editingEntry.invoice_number}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, invoice_number: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Lot / Boxes</label>
                  <input
                    type="text"
                    value={editingEntry.lot_boxes}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, lot_boxes: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                >
                  Cancel (Esc)
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-5 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md disabled:opacity-50"
                >
                  {editSaving ? 'Saving...' : 'Update Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-gray-800">Delete Dispatch Entry</h3>
            <p className="text-sm text-gray-600">
              Delete dispatch for <span className="font-semibold text-gray-900">{deleteTarget.customer_name}</span>{' '}
              ({fmtDate(deleteTarget.dispatch_date)}, {deleteTarget.transport})? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-sm font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      <DispatchImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onSuccess={(count) => {
          showToast(`Imported ${count} dispatch ${count === 1 ? 'entry' : 'entries'}`);
          fetchEntries();
          loadMeta();
        }}
        transporters={activeTransporters}
      />

      {/* Linked Material Out Details Modal */}
      {inspectingOrder && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-gray-800">Linked Material Out Order</h3>
                <p className="text-xs text-gray-500">Invoice No: {inspectingOrder.invoice_number}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingOrder(null)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none"
              >
                &times;
              </button>
            </div>

            {inspectLoading ? (
              <p className="text-sm text-gray-500 py-4 text-center">Loading order details...</p>
            ) : inspectingOrder.notFound ? (
              <p className="text-sm text-gray-500 py-2">No Material Out record found for this Invoice No.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 bg-gray-50 rounded-lg p-3 text-xs">
                  <div>
                    <span className="text-gray-400 block">MO #</span>
                    <span className="font-semibold text-gray-900">{inspectingOrder.mo_number || '—'}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Order No.</span>
                    <span className="font-semibold text-gray-900">{inspectingOrder.order_no || '—'}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Customer</span>
                    <span className="font-medium text-gray-900">{inspectingOrder.customer_name}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 block">Material Out Date</span>
                    <span className="font-medium text-gray-900">
                      {fmtDate(inspectingOrder.material_out_date)}
                      {inspectingOrder.workspace && (
                        <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-blue-50 text-blue-700 border border-blue-200">
                          {inspectingOrder.workspace === 'new' ? 'New' : 'Old (2026)'}
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                {inspectingOrder.items && inspectingOrder.items.length > 0 && (
                  <div className="border border-gray-200 rounded-lg overflow-hidden max-h-60 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase">
                        <tr>
                          <th className="px-3 py-2">Product</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {inspectingOrder.items.map((it, i) => {
                          const hasSub = it.sub_unit && it.qty_per_box;
                          const boxes = hasSub ? Math.floor(it.quantity / it.qty_per_box) : 0;
                          const loose = hasSub ? it.quantity % it.qty_per_box : it.quantity;
                          const qtyLabel = hasSub
                            ? [boxes > 0 ? `${boxes} ${it.unit}` : '', loose > 0 || boxes === 0 ? `${loose} ${it.sub_unit}` : '']
                                .filter(Boolean)
                                .join(' + ')
                            : `${it.quantity} ${it.unit || ''}`;
                          return (
                            <tr key={i}>
                              <td className="px-3 py-2 font-medium text-gray-800">{it.product_name}</td>
                              <td className="px-3 py-2 text-right text-gray-700 whitespace-nowrap">{qtyLabel}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              {canViewIms && inspectingOrder.order_id && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = inspectingOrder.order_id;
                    setInspectingOrder(null);
                    navigate(`/orders/${targetId}`);
                  }}
                  disabled={inspectingOrder.workspace === 'new' && workspaceMode !== 'new'}
                  title={inspectingOrder.workspace === 'new' && workspaceMode !== 'new' ? 'Unlock New (2027) workspace in Inventory System first to view this order' : 'Open order in Inventory System'}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: '#2057A5' }}
                >
                  {inspectingOrder.workspace === 'new' && workspaceMode !== 'new'
                    ? 'Unlock New in IMS to Open'
                    : 'Open in Inventory →'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectingOrder(null)}
                className="px-4 py-2 text-xs sm:text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
              >
                Close (Esc)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
