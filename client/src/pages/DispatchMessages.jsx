import { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../services/api';
import DateInput from '../components/DateInput';
import DateSortButton from '../components/DateSortButton';
import SearchableSelect from '../components/SearchableSelect';
import Pagination from '../components/Pagination';
import { fmtDate } from '../utils/date';
import { formatWhatsappMessage } from '../utils/erpAccess';

export default function DispatchMessages() {
  const [transporters, setTransporters] = useState([]);
  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [transport, setTransport] = useState('All');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [copiedId, setCopiedId] = useState(null);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    api
      .get('/dispatch/transporters')
      .then((res) => setTransporters(res.data || []))
      .catch(() => {});
  }, []);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        transport: transport || 'All',
        sort_order: sortOrder,
        page,
        limit,
      };
      if (search.trim()) params.search = search.trim();
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;

      const res = await api.get('/dispatch/entries', { params });
      setEntries(res.data?.data || []);
      setTotal(res.data?.total || 0);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [transport, search, fromDate, toDate, sortOrder, page, limit]);

  useEffect(() => {
    const timer = setTimeout(fetchEntries, 180);
    return () => clearTimeout(timer);
  }, [fetchEntries]);

  const transportOptions = useMemo(
    () => [
      { value: 'All', label: 'All Transporters' },
      ...transporters.map((t) => ({ value: t.name, label: t.name })),
    ],
    [transporters]
  );

  const hasFilters = Boolean(search.trim() || fromDate || toDate || (transport && transport !== 'All'));

  const clearFilters = () => {
    setTransport('All');
    setSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const handleCopyOne = async (entry) => {
    try {
      await navigator.clipboard.writeText(formatWhatsappMessage(entry));
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAllVisible = async () => {
    if (entries.length === 0) return;
    const text = entries
      .map((entry) => `*${entry.customer_name}*\n${formatWhatsappMessage(entry)}`)
      .join('\n\n------------------------------\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Final Messages (WhatsApp)</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Ready-to-send customer dispatch messages formatted with invoice, date, transport, and LR number
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyAllVisible}
          disabled={entries.length === 0}
          className="px-4 py-2 text-xs sm:text-sm font-semibold bg-green-600 hover:bg-green-700 text-white rounded-md transition-colors disabled:opacity-50 cursor-pointer"
        >
          {copiedAll ? 'Copied All!' : `Copy Page Messages (${entries.length})`}
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search customer, LR, invoice..."
          className="w-full sm:w-64 px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
        />

        <div className="w-48">
          <SearchableSelect
            options={transportOptions}
            value={transport}
            onChange={(val) => {
              setTransport(val || 'All');
              setPage(1);
            }}
            placeholder="All Transporters"
          />
        </div>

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

      {/* Cards Grid */}
      {loading ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-400 text-sm">
          Loading messages...
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-400 text-sm">
          No dispatch messages match your filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {entries.map((entry) => {
            const msg = formatWhatsappMessage(entry);
            const waUrl = `https://wa.me/?text=${encodeURIComponent(msg)}`;
            return (
              <div
                key={entry.id}
                className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <div className="font-semibold text-gray-900 text-sm">{entry.customer_name}</div>
                      <div className="text-xs text-gray-500">
                        {fmtDate(entry.dispatch_date)}
                        {entry.destination ? ` • ${entry.destination}` : ''}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                      {entry.transport}
                    </span>
                  </div>

                  <pre className="whitespace-pre-wrap font-sans text-xs text-gray-800 bg-green-50/70 border border-green-200 rounded-md p-3 leading-relaxed">
                    {msg}
                  </pre>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopyOne(entry)}
                    className="flex-1 py-1.5 px-3 text-xs font-semibold rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 transition-colors cursor-pointer"
                  >
                    {copiedId === entry.id ? 'Copied!' : 'Copy Message'}
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-1.5 px-3 text-xs font-semibold rounded bg-green-600 hover:bg-green-700 text-white text-center transition-colors"
                  >
                    Open WhatsApp
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
  );
}
