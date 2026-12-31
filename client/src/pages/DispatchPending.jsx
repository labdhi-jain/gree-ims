import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DateInput from '../components/DateInput';
import DateSortButton from '../components/DateSortButton';
import SearchableSelect from '../components/SearchableSelect';
import Pagination from '../components/Pagination';
import { fmtDate } from '../utils/date';
import { handleFormKeyDown } from '../utils/formKeyboard';
import { hasImsAccess, canDispatchEdit } from '../utils/erpAccess';

const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export default function DispatchPending() {
  const { user, workspaceMode } = useAuth();
  const navigate = useNavigate();
  const canEdit = canDispatchEdit(user);
  const canViewIms = hasImsAccess(user);
  const editFormRef = useRef(null);

  const [tab, setTab] = useState('unbooked'); // 'unbooked' | 'incomplete'
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);

  const [unbookedRows, setUnbookedRows] = useState([]);
  const [unbookedTotal, setUnbookedTotal] = useState(0);
  const [incompleteRows, setIncompleteRows] = useState([]);
  const [incompleteTotal, setIncompleteTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');

  const [transporters, setTransporters] = useState([]);
  const [inspectingOrder, setInspectingOrder] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const [editingEntry, setEditingEntry] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3000);
  };

  useEffect(() => {
    api
      .get('/dispatch/transporters')
      .then((res) => setTransporters(res.data || []))
      .catch(() => {});
  }, []);

  const fetchPending = useCallback(async () => {
    setLoading(true);
    try {
      const common = {
        sort_order: sortOrder,
        page: tab === 'unbooked' ? page : 1,
        limit: tab === 'unbooked' ? limit : 1,
      };
      const incCommon = {
        missing_any: 'true',
        sort_order: sortOrder,
        page: tab === 'incomplete' ? page : 1,
        limit: tab === 'incomplete' ? limit : 1,
      };

      if (search.trim()) {
        common.search = search.trim();
        incCommon.search = search.trim();
      }
      if (fromDate) {
        common.from_date = fromDate;
        incCommon.from_date = fromDate;
      }
      if (toDate) {
        common.to_date = toDate;
        incCommon.to_date = toDate;
      }

      const [unbookedRes, incompleteRes] = await Promise.all([
        api.get('/dispatch/pending-invoices', { params: { ...common, paginated: 'true' } }),
        api.get('/dispatch/entries', { params: incCommon }),
      ]);

      setUnbookedRows(unbookedRes.data?.data || []);
      setUnbookedTotal(unbookedRes.data?.total || 0);
      setIncompleteRows(incompleteRes.data?.data || []);
      setIncompleteTotal(incompleteRes.data?.total || 0);
    } catch {
      setUnbookedRows([]);
      setIncompleteRows([]);
    } finally {
      setLoading(false);
    }
  }, [tab, search, fromDate, toDate, sortOrder, page, limit]);

  useEffect(() => {
    const t = setTimeout(fetchPending, 180);
    return () => clearTimeout(t);
  }, [fetchPending]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (editingEntry) setEditingEntry(null);
        else if (inspectingOrder) setInspectingOrder(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingEntry, inspectingOrder]);

  const openOrderModal = async (invoiceNumber) => {
    if (!invoiceNumber) return;
    setInspectLoading(true);
    setInspectingOrder({ invoice_number: invoiceNumber });
    try {
      const res = await api.get('/dispatch/lookup-invoice', { params: { invoice_number: invoiceNumber } });
      if (res.data?.found) {
        setInspectingOrder(res.data.order);
      } else {
        setInspectingOrder({ notFound: true, invoice_number: invoiceNumber });
      }
    } catch {
      setInspectingOrder({ notFound: true, invoice_number: invoiceNumber });
    } finally {
      setInspectLoading(false);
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
      showToast('Dispatch details updated');
      fetchPending();
    } catch (err) {
      setEditError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to update');
    } finally {
      setEditSaving(false);
    }
  };

  const handleExport = async () => {
    try {
      const params = { search: search.trim() || undefined, from_date: fromDate || undefined, to_date: toDate || undefined, sort_order: sortOrder, limit: 'all' };
      if (tab === 'unbooked') {
        const res = await api.get('/dispatch/pending-invoices', { params: { ...params, paginated: 'true' } });
        const list = res.data?.data || [];
        if (list.length === 0) return showToast('No pending rows to export');
        const sheet = list.map((r) => ({
          'Material Out Date': fmtDate(r.material_out_date),
          'Invoice No.': r.invoice_number,
          'Order No.': r.order_no || '',
          'MO #': r.mo_number || '',
          'Customer Name': r.customer_name,
          Destination: r.destination || '',
          'Lot / Boxes': r.lot_boxes || '',
          Status: 'Not Dispatched',
        }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), 'Pending Dispatch');
        XLSX.writeFile(wb, `pending-dispatch-orders-${todayISO()}.xlsx`);
      } else {
        const res = await api.get('/dispatch/entries', { params: { ...params, missing_any: 'true', limit: 500 } });
        const list = res.data?.data || [];
        if (list.length === 0) return showToast('No incomplete rows to export');
        const sheet = list.map((r) => ({
          Date: fmtDate(r.dispatch_date),
          'Customer Name': r.customer_name,
          Transport: r.transport,
          'LR No.': r.lr_number || 'PENDING',
          'Invoice No.': r.invoice_number || 'PENDING',
          Destination: r.destination || '',
          'Lot / Boxes': r.lot_boxes || '',
        }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), 'Missing LR or Invoice');
        XLSX.writeFile(wb, `pending-lr-invoice-${todayISO()}.xlsx`);
      }
    } catch {
      showToast('Failed to export Excel');
    }
  };

  const hasFilters = Boolean(search.trim() || fromDate || toDate);
  const clearFilters = () => {
    setSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const activeTotal = tab === 'unbooked' ? unbookedTotal : incompleteTotal;
  const activeTransportOptions = transporters
    .filter((t) => t.is_active !== false)
    .map((t) => ({ value: t.name, label: t.name }));
  if (
    editingEntry?.transport &&
    !activeTransportOptions.some((o) => o.value.toLowerCase() === editingEntry.transport.toLowerCase())
  ) {
    activeTransportOptions.push({ value: editingEntry.transport, label: editingEntry.transport });
  }

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium">
          {toast}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Pending Data</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Track Material Out invoices awaiting dispatch entry and dispatches missing LR or Invoice numbers (2027 New workspace)
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="px-3.5 py-2 text-xs sm:text-sm font-medium border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 rounded-md transition-colors cursor-pointer self-start sm:self-auto"
        >
          Export Excel
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-1 px-3 pt-2.5 border-b border-gray-200">
          <button
            type="button"
            onClick={() => {
              setTab('unbooked');
              setPage(1);
            }}
            className={`px-4 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              tab === 'unbooked'
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <span>Not Dispatched Yet (Material Out)</span>
            <span
              className={`px-2 py-0.5 text-[11px] rounded-full font-semibold ${
                tab === 'unbooked' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {unbookedTotal}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('incomplete');
              setPage(1);
            }}
            className={`px-4 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              tab === 'incomplete'
                ? 'border-amber-600 text-amber-900'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <span>Missing LR / Invoice (In Dispatch)</span>
            <span
              className={`px-2 py-0.5 text-[11px] rounded-full font-semibold ${
                tab === 'incomplete' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {incompleteTotal}
            </span>
          </button>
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
            placeholder="Search customer, invoice no, order no, MO #..."
            className="w-full sm:w-72 px-3 py-2 border border-gray-300 bg-white rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
          />

          <div className="w-36">
            <DateInput
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="w-36">
            <DateInput
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <DateSortButton
            sortOrder={sortOrder}
            onToggle={() => {
              setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'));
              setPage(1);
            }}
          />

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-2.5 py-2 text-xs sm:text-sm rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <span>&times;</span>
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Table Content */}
        {tab === 'unbooked' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Out Date</th>
                  <th className="px-4 py-3">Invoice No.</th>
                  <th className="px-4 py-3">Order No.</th>
                  <th className="px-4 py-3">MO #</th>
                  <th className="px-4 py-3">Customer Name</th>
                  <th className="px-4 py-3">Destination</th>
                  <th className="px-4 py-3">Lot / Boxes</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                      Loading pending orders...
                    </td>
                  </tr>
                ) : unbookedRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-gray-400">
                      All completed New (2027) Material Out invoices have been entered in Dispatch Management.
                    </td>
                  </tr>
                ) : (
                  unbookedRows.map((row) => (
                    <tr key={row.order_id} className="hover:bg-gray-50/80">
                      <td className="px-4 py-3 whitespace-nowrap text-gray-700 font-medium">
                        {fmtDate(row.material_out_date)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold text-gray-900">
                        {row.invoice_number}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-gray-700">
                        {row.order_no || <span className="text-gray-300">&mdash;</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 text-xs font-mono rounded bg-blue-50 text-blue-700 border border-blue-200">
                          {row.mo_number || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {row.customer_name}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {row.destination || <span className="text-gray-300">&mdash;</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                        {row.lot_boxes ? `${row.lot_boxes} Box` : <span className="text-gray-300">&mdash;</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                          Dispatch Pending
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right space-x-3">
                        <button
                          type="button"
                          onClick={() => openOrderModal(row.invoice_number)}
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          View Items
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => navigate(`/dispatch?invoice=${encodeURIComponent(row.invoice_number)}`)}
                            className="px-2.5 py-1 text-xs font-semibold bg-yellow-400 hover:bg-yellow-500 text-gray-900 rounded cursor-pointer"
                          >
                            Dispatch Now &rarr;
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer Name</th>
                  <th className="px-4 py-3">Transport</th>
                  <th className="px-4 py-3">LR No.</th>
                  <th className="px-4 py-3">Invoice No.</th>
                  <th className="px-4 py-3">Destination</th>
                  <th className="px-4 py-3">Lot</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                      Loading incomplete entries...
                    </td>
                  </tr>
                ) : incompleteRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-400">
                      No dispatch entries are missing LR No. or Invoice No.
                    </td>
                  </tr>
                ) : (
                  incompleteRows.map((entry) => (
                    <tr key={entry.id} className="hover:bg-gray-50/80">
                      <td className="px-4 py-3 whitespace-nowrap text-gray-700 font-medium">
                        {fmtDate(entry.dispatch_date)}
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {entry.customer_name}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          {entry.transport}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {entry.lr_number ? (
                          <span className="font-mono text-xs text-gray-800">{entry.lr_number}</span>
                        ) : (
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
                            LR Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {entry.invoice_number ? (
                          <span className="text-gray-800">{entry.invoice_number}</span>
                        ) : (
                          <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-amber-50 text-amber-700 border border-amber-200">
                            Invoice Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {entry.destination || <span className="text-gray-300">&mdash;</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {entry.lot_boxes ?? <span className="text-gray-300">&mdash;</span>}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">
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
                                weight: entry.weight ?? '',
                                lr_number: entry.lr_number || '',
                                destination: entry.destination || '',
                                invoice_number: entry.invoice_number || '',
                                lot_boxes: entry.lot_boxes ?? '',
                              });
                            }}
                            className="px-2.5 py-1 text-xs font-semibold bg-yellow-400 hover:bg-yellow-500 text-gray-900 rounded cursor-pointer"
                          >
                            Update LR / Details
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-3 border-t border-gray-100">
          <Pagination
            page={page}
            total={activeTotal}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={(n) => {
              setLimit(n);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* View Order Items Modal */}
      {inspectingOrder && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-gray-800">Pending Material Out Order</h3>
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
              <p className="text-sm text-gray-500 py-2">Order details not found.</p>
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
                    <span className="font-medium text-gray-900">{fmtDate(inspectingOrder.material_out_date)}</span>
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

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {canViewIms && inspectingOrder.order_id && (
                <button
                  type="button"
                  onClick={() => {
                    const oid = inspectingOrder.order_id;
                    setInspectingOrder(null);
                    navigate(`/orders/${oid}`);
                  }}
                  disabled={workspaceMode !== 'new'}
                  title={workspaceMode !== 'new' ? 'Unlock New (2027) workspace in Inventory System first to view this order' : 'Open order in Inventory System'}
                  className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: '#2057A5' }}
                >
                  {workspaceMode === 'new' ? 'Open in Inventory →' : 'Unlock New in IMS to Open'}
                </button>
              )}
              {canEdit && inspectingOrder.invoice_number && (
                <button
                  type="button"
                  onClick={() => {
                    const inv = inspectingOrder.invoice_number;
                    setInspectingOrder(null);
                    navigate(`/dispatch?invoice=${encodeURIComponent(inv)}`);
                  }}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold bg-yellow-400 hover:bg-yellow-500 text-gray-900 rounded-md cursor-pointer"
                >
                  Dispatch Now &rarr;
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

      {/* Update Incomplete Dispatch Modal */}
      {editingEntry && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-800">Update Dispatch Details</h3>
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
                    options={activeTransportOptions}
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
                    value={editingEntry.customer_name}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, customer_name: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">LR No.</label>
                  <input
                    type="text"
                    autoFocus
                    value={editingEntry.lr_number}
                    onChange={(e) =>
                      setEditingEntry((prev) => ({ ...prev, lr_number: e.target.value }))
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

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Weight (kg)</label>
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
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
