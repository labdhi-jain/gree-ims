import { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import api from '../services/api';

const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const pickField = (rowObj, candidates) => {
  for (const [rawKey, val] of Object.entries(rowObj)) {
    if (candidates.includes(normalizeKey(rawKey))) {
      return val;
    }
  }
  return '';
};

const pad2 = (n) => String(n).padStart(2, '0');

const toIsoDate = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return '';
  if (val instanceof Date && !isNaN(val)) {
    return `${val.getFullYear()}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 1000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y >= 1990 && parsed.y <= 2100) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
  }
  const s = String(val).trim().replace(/\\/g, '/').replace(/\./g, '/').replace(/-/g, '/');
  // Match YYYY/MM/DD
  let m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }
  // Match DD/MM/YYYY, MM/DD/YYYY, DD/MM/YY
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    let a = Number(m[1]), b = Number(m[2]), y = Number(m[3]);
    if (y < 100) y += 2000;
    // Fix common Excel year typo like "0205" -> 2025 if noticed or invalid year
    if (y >= 200 && y < 300) y += 1800;
    let d = a, mo = b;
    // If raw original used slashes (M/D/YYYY US Excel export) vs dots/dashes (DD.MM.YYYY), prefer DD/MM unless second > 12
    const rawStr = String(val).trim();
    if (rawStr.includes('/') && !rawStr.includes('.') && !rawStr.includes('-')) {
      // Excel formatted M/D/YYYY if b > 12 or a <= 12: wait if a > 12 then a is definitely day
      if (a > 12 && b <= 12) { d = a; mo = b; }
      else if (b > 12 && a <= 12) { mo = a; d = b; }
      else { mo = a; d = b; } // Excel M/D/YYYY default when cell has '/'
    } else {
      // Dot/dash/backslash Indian DD.MM.YYYY format
      if (b > 12 && a <= 12) { mo = a; d = b; }
      else { d = a; mo = b; }
    }
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
  }
  return '';
};

const TRANSPORT_ALIASES = {
  pragati: 'Pragathi',
  pragathi: 'Pragathi',
  vrl: 'VRL',
  'pon pure': 'Pon Pure',
  ponpure: 'Pon Pure',
  abt: 'ABT',
  cxl: 'CXL Logistics',
  'cxl logistics': 'CXL Logistics',
  other: 'Others',
  others: 'Others',
};

export function downloadDispatchDemoTemplate(transporters = []) {
  const names = transporters.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean);
  const firstTrans = names[0] || 'Pragathi';
  const secondTrans = names[1] || 'VRL';

  const sampleRows = [
    {
      Date: '28/12/2026',
      'Customer Name': 'Sample Traders Pvt Ltd',
      Weight: 320,
      'LR No.': '25CHI14749',
      Destination: 'BANGALORE',
      Transport: firstTrans,
      'Invoice Number': '1841',
      Lot: 12,
    },
    {
      Date: '28/12/2026',
      'Customer Name': 'Sample Hardware Agency',
      Weight: 185.5,
      'LR No.': '',
      Destination: 'MADURAI',
      Transport: secondTrans,
      'Invoice Number': '1842',
      Lot: '',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 30 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Dispatch');

  const guideRows = [
    ['Column', 'Required?', 'Notes'],
    ['Date', 'Yes', 'Dispatch date (DD/MM/YYYY or Excel date)'],
    ['Customer Name', 'Yes', 'Customer / Party name'],
    ['Weight', 'Optional', 'Numeric weight (supports decimals like 229.012)'],
    ['LR No.', 'Optional', 'LR / Docket number (can be left blank and updated later)'],
    ['Destination', 'Optional', 'Delivery city / destination'],
    ['Transport', 'Yes', `Available: ${names.join(', ') || 'Pragathi, VRL, Pon Pure, ABT, CXL Logistics, Others'}`],
    ['Invoice Number', 'Optional', 'Invoice number (e.g. 1841 or 1837 & 1840)'],
    ['Lot', 'Optional', 'Optional number of boxes / lots'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 65 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Reference Guide');

  XLSX.writeFile(wb, 'dispatch-bulk-template.xlsx');
}

export default function DispatchImportModal({ isOpen, onClose, onSuccess, transporters = [] }) {
  const [workbook, setWorkbook] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [parseError, setParseError] = useState('');
  const [serverErrors, setServerErrors] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const transMap = new Map(transporters.map((t) => [t.name.toLowerCase(), t.name]));
  const resolveTransport = (raw, fallbackSheetName = '') => {
    let val = String(raw ?? '').trim();
    if (!val && fallbackSheetName && !['master', 'sheet1', 'dispatch', 'sheet10'].includes(fallbackSheetName.toLowerCase())) {
      val = fallbackSheetName;
    }
    if (!val) return '';
    const lower = val.toLowerCase();
    if (transMap.has(lower)) return transMap.get(lower);
    const alias = TRANSPORT_ALIASES[lower];
    return alias ? transMap.get(alias.toLowerCase()) || alias : val;
  };

  const parseSheet = (wb, sheetName) => {
    setParseError('');
    setServerErrors([]);
    try {
      const sheet = wb.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
      const nonEmpty = rawRows.filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''));

      if (nonEmpty.length === 0) {
        setParseError(`No rows found in sheet "${sheetName}".`);
        setRows([]);
        return;
      }

      const mapped = [];
      nonEmpty.forEach((raw, idx) => {
        const customerName = String(pickField(raw, ['customername', 'customer', 'name', 'partyname'])).trim();
        const rawDate = pickField(raw, ['date', 'dispatchdate']);
        const dispatchDate = toIsoDate(rawDate);
        const weightRaw = pickField(raw, ['weight', 'wt']);
        const lrNumber = String(pickField(raw, ['lrno', 'lrnumber', 'lr'])).trim();
        const destination = String(pickField(raw, ['destination', 'dest', 'city'])).trim();
        const rawTrans = pickField(raw, ['transport', 'transportname', 'transporter']);
        const transport = resolveTransport(rawTrans, sheetName);
        const invoiceNumber = String(pickField(raw, ['invoicenumber', 'invoiceno', 'invoice'])).trim();
        const lotRaw = pickField(raw, ['lot', 'lotboxes', 'boxes']);
        const entryDate = toIsoDate(pickField(raw, ['dateofentry', 'entrydate']));

        // Skip obvious placeholder rows like "LR MISSING" when all data fields except notice are blank
        if (customerName.toUpperCase() === 'LR MISSING' && !dispatchDate) return;

        const errs = [];
        if (!dispatchDate) errs.push('Invalid/missing Date');
        if (!customerName) errs.push('Missing Customer Name');
        if (!transport) errs.push('Missing Transport');

        let weightStr = String(weightRaw ?? '').trim();
        if (weightStr !== '' && (!Number.isFinite(Number(weightStr)) || Number(weightStr) < 0)) {
          errs.push('Invalid Weight');
        }
        let lotStr = String(lotRaw ?? '').trim();
        if (lotStr !== '' && (!Number.isInteger(Number(lotStr)) || Number(lotStr) < 0)) {
          errs.push('Invalid Lot');
        }

        mapped.push({
          _id: `${idx}-${Date.now()}`,
          rowNumber: idx + 2,
          dispatch_date: dispatchDate,
          raw_date: String(rawDate ?? '').trim(),
          customer_name: customerName,
          weight: weightStr,
          lr_number: lrNumber,
          destination,
          transport,
          invoice_number: invoiceNumber,
          lot_boxes: lotStr,
          entry_date: entryDate,
          errors: errs,
        });
      });

      setRows(mapped);
    } catch {
      setParseError(`Could not parse sheet "${sheetName}".`);
      setRows([]);
    }
  };

  const handleFile = async (file) => {
    if (!file) return;
    setFileName(file.name);
    setParseError('');
    setServerErrors([]);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: false });
      const usableSheets = wb.SheetNames.filter((n) => !['reference guide', 'input', 'final message'].includes(n.toLowerCase()));
      if (usableSheets.length === 0) {
        setParseError('Excel file contains no data sheets.');
        return;
      }
      const preferred = usableSheets.find((n) => n.toLowerCase() === 'master') || usableSheets[0];
      setWorkbook(wb);
      setSheetNames(usableSheets);
      setSelectedSheet(preferred);
      parseSheet(wb, preferred);
    } catch {
      setParseError('Could not read Excel file. Please upload a valid .xlsx, .xls, or .csv file.');
      setRows([]);
    }
  };

  const removeRow = (id) => {
    setRows((prev) => prev.filter((r) => r._id !== id));
  };

  const resetFile = () => {
    setWorkbook(null);
    setSheetNames([]);
    setSelectedSheet('');
    setFileName('');
    setRows([]);
    setParseError('');
    setServerErrors([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const invalidCount = rows.filter((r) => r.errors.length > 0).length;
  const validRows = rows.filter((r) => r.errors.length === 0);

  const removeInvalidRows = () => {
    setRows(validRows);
  };

  const handleImport = async () => {
    if (rows.length === 0 || invalidCount > 0) return;
    setUploading(true);
    setServerErrors([]);
    setParseError('');
    try {
      const payload = rows.map((r) => ({
        rowNumber: r.rowNumber,
        dispatch_date: r.dispatch_date,
        customer_name: r.customer_name,
        weight: r.weight !== '' ? Number(r.weight) : null,
        lr_number: r.lr_number || null,
        destination: r.destination || null,
        transport: r.transport,
        invoice_number: r.invoice_number || null,
        lot_boxes: r.lot_boxes !== '' ? Number(r.lot_boxes) : null,
        entry_date: r.entry_date || null,
      }));
      const { data } = await api.post('/dispatch/entries/bulk', { entries: payload });
      onSuccess?.(data);
      resetFile();
      onClose();
    } catch (err) {
      const data = err.response?.data;
      if (Array.isArray(data?.rowErrors) && data.rowErrors.length > 0) {
        setServerErrors(data.rowErrors);
        setParseError(data.error || 'Import failed.');
      } else {
        setParseError(data?.error?.message || data?.error || 'Import failed');
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col relative z-10 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Import Dispatch Excel</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Supports the demo template or your multi-tab Google Sheet export (e.g. Master, Pragathi, VRL, ABT, Pon Pure, CXL, Others).
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded" aria-label="Close">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="text-xs text-gray-700 space-y-1">
              <p className="font-semibold text-gray-900 text-sm">Excel Format</p>
              <p>
                Required: <span className="font-medium">Date*</span>, <span className="font-medium">Customer Name*</span>, <span className="font-medium">Transport*</span> &bull; Optional: <span className="font-medium">Weight</span>, <span className="font-medium">LR No.</span>, <span className="font-medium">Destination</span>, <span className="font-medium">Invoice Number</span>, <span className="font-medium">Lot</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadDispatchDemoTemplate(transporters)}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-yellow-400 text-gray-800 hover:bg-yellow-100 rounded font-medium text-sm flex-shrink-0 shadow-sm transition-colors"
            >
              <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download Demo File
            </button>
          </div>

          {rows.length === 0 && !workbook ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
                dragActive ? 'border-yellow-500 bg-yellow-50' : 'border-gray-300 hover:border-yellow-500 hover:bg-gray-50'
              }`}
            >
              <p className="text-sm font-medium text-gray-700">Click to choose an Excel file or drag & drop here</p>
              <p className="text-xs text-gray-400 mt-1">Supports .xlsx, .xls, and .csv</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="hidden"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 px-4 py-2.5 rounded border border-gray-200">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-medium text-gray-800">{fileName}</span>
                  {sheetNames.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-500">Sheet:</span>
                      <select
                        value={selectedSheet}
                        onChange={(e) => {
                          setSelectedSheet(e.target.value);
                          parseSheet(workbook, e.target.value);
                        }}
                        className="border border-gray-300 rounded px-2 py-1 text-xs bg-white"
                      >
                        {sheetNames.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">
                    {rows.length} rows
                  </span>
                  {invalidCount > 0 ? (
                    <>
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700">
                        {invalidCount} error{invalidCount !== 1 ? 's' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={removeInvalidRows}
                        className="text-xs text-red-600 hover:underline font-medium"
                      >
                        Remove invalid rows ({invalidCount})
                      </button>
                    </>
                  ) : rows.length > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700">
                      Ready to import
                    </span>
                  ) : null}
                </div>
                <button type="button" onClick={resetFile} className="text-xs text-gray-500 hover:text-red-600 font-medium underline">
                  Choose another file
                </button>
              </div>

              {rows.length > 0 && (
                <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-80">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Date</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Customer Name</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Transport</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">LR No.</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Invoice</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Weight</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Destination</th>
                        <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Status</th>
                        <th className="px-3 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {rows.slice(0, 200).map((r) => (
                        <tr key={r._id} className={r.errors.length > 0 ? 'bg-red-50' : 'hover:bg-gray-50'}>
                          <td className="px-3 py-2 whitespace-nowrap text-gray-700">
                            {r.dispatch_date || <span className="text-red-500">{r.raw_date || 'Missing'}</span>}
                          </td>
                          <td className="px-3 py-2 font-medium text-gray-900">
                            {r.customer_name || <span className="text-red-500 italic">Missing</span>}
                          </td>
                          <td className="px-3 py-2 text-gray-700">{r.transport || <span className="text-red-500 italic">Missing</span>}</td>
                          <td className="px-3 py-2 text-gray-600">{r.lr_number || '-'}</td>
                          <td className="px-3 py-2 text-gray-600">{r.invoice_number || '-'}</td>
                          <td className="px-3 py-2 text-gray-600">{r.weight || '-'}</td>
                          <td className="px-3 py-2 text-gray-600">{r.destination || '-'}</td>
                          <td className="px-3 py-2">
                            {r.errors.length > 0 ? (
                              <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                            ) : (
                              <span className="text-green-600 font-medium">OK</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button type="button" onClick={() => removeRow(r._id)} className="text-gray-400 hover:text-red-600" title="Remove row">
                              &times;
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > 200 && (
                    <div className="px-3 py-2 bg-gray-50 text-xs text-gray-500 border-t">
                      Showing first 200 of {rows.length} rows (all {rows.length} will be imported).
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {parseError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700 space-y-1">
              <p className="font-medium">{parseError}</p>
              {serverErrors.length > 0 && (
                <ul className="list-disc list-inside text-xs space-y-0.5">
                  {serverErrors.slice(0, 10).map((e, idx) => (
                    <li key={idx}>Row {e.row} ({e.customer_name}): {e.error}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-between bg-gray-50">
          <span className="text-xs text-gray-400">Esc to close</span>
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 text-gray-600 bg-white border border-gray-300 rounded hover:bg-gray-100 text-sm">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={uploading || rows.length === 0 || invalidCount > 0}
              className="px-5 py-2 bg-yellow-500 text-gray-900 font-semibold rounded hover:bg-yellow-600 disabled:opacity-50 text-sm transition-colors"
            >
              {uploading ? 'Importing...' : `Import ${rows.length > 0 ? rows.length : ''} Entries`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
