import { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import api from '../services/api';
import SearchableSelect from './SearchableSelect';
import DateInput from './DateInput';
import { handleFormKeyDown } from '../utils/formKeyboard';

const normMatch = (s) =>
  String(s ?? '')
    .replace(/[\u00A0\s]+/g, ' ')
    .replace(/[\u2010-\u2015]/g, '-')
    .trim()
    .toLowerCase();

const todayISO = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const pickField = (rowObj, candidates) => {
  for (const [rawKey, val] of Object.entries(rowObj)) {
    if (candidates.includes(normalizeKey(rawKey))) {
      return val;
    }
  }
  return '';
};

const toISODate = (val) => {
  if (val === '' || val === null || val === undefined) return { valid: true, iso: null };

  // Handle Excel serial date numbers (days since 1899-12-30)
  if (typeof val === 'number' && Number.isFinite(val)) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y >= 1900 && parsed.y <= 2100) {
      return {
        valid: true,
        iso: `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`,
      };
    }
    return { valid: false, iso: null };
  }

  const s = String(val).trim();
  if (!s) return { valid: true, iso: null };

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return {
        valid: true,
        iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return { valid: false, iso: null };
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const dmyMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return {
        valid: true,
        iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      };
    }
    return { valid: false, iso: null };
  }

  return { valid: false, iso: null };
};

const fmtUnitInfo = (p) => {
  if (p.sub_unit && p.qty_per_box) {
    return `1 ${p.unit} = ${p.qty_per_box} ${p.sub_unit}`;
  }
  return p.unit || 'PCS';
};

export function downloadMaterialInDemoTemplate(products = []) {
  const activeProducts = products.filter((p) => p.status !== 'inactive');
  const sourceList = (activeProducts.length > 0 ? activeProducts : products)
    .slice()
    .sort((a, b) => (a.product_name || '').localeCompare(b.product_name || ''));

  const templateRows =
    sourceList.length > 0
      ? sourceList.map((p) => ({
          'Product Name': p.product_name,
          'Product Code': p.product_code || '',
          Category: p.category || '',
          'Unit Info': fmtUnitInfo(p),
          Quantity: '',
          'Unit Type': p.unit || 'PCS',
          'Batch Number': '',
          'Manufacture Date': '',
          'Expiry Date': '',
        }))
      : [
          {
            'Product Name': 'Sample Product',
            'Product Code': 'SAMPLE-001',
            Category: 'General',
            'Unit Info': '1 Box = 24 PCS',
            Quantity: 10,
            'Unit Type': 'Box',
            'Batch Number': 'BATCH-01',
            'Manufacture Date': '01/12/2026',
            'Expiry Date': '01/12/2027',
          },
        ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(templateRows);
  ws['!cols'] = [
    { wch: 36 }, // Product Name
    { wch: 18 }, // Product Code
    { wch: 24 }, // Category
    { wch: 18 }, // Unit Info
    { wch: 12 }, // Quantity
    { wch: 14 }, // Unit Type
    { wch: 18 }, // Batch Number
    { wch: 18 }, // Manufacture Date
    { wch: 16 }, // Expiry Date
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Material In');

  const guideRows = [
    ['Column', 'Required?', 'Notes'],
    ['Product Name', 'Pre-filled', 'All active products from your system are pre-listed here — do not rename'],
    ['Product Code', 'Pre-filled', 'Used for exact product matching in your system'],
    ['Category / Unit Info', 'Reference', 'For reference only (shows conversion e.g. 1 Box = 24 PCS)'],
    ['Quantity', 'Enter for received items', 'Leave blank (or 0) for products not in this shipment — blank rows are skipped automatically'],
    ['Unit Type', 'Optional', 'Defaults to product primary unit (e.g. Box). Change to Sub Unit (e.g. PCS / Roll) if entering loose pieces'],
    ['Batch Number', 'Optional', 'Enter batch number if tracking batches'],
    ['Manufacture Date', 'Optional', 'DD/MM/YYYY format (e.g. 15/12/2026)'],
    ['Expiry Date', 'Optional', 'DD/MM/YYYY format (e.g. 15/12/2028)'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 22 }, { wch: 24 }, { wch: 78 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Reference Guide');

  XLSX.writeFile(wb, `material-in-products-${todayISO()}.xlsx`);
}

export default function MaterialInBulkUploadModal({
  isOpen,
  onClose,
  onSuccess,
  products = [],
  suppliers = [],
}) {
  const [supplierId, setSupplierId] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayISO);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [partyName, setPartyName] = useState('');

  const [fileName, setFileName] = useState('');
  const [rawParsedRows, setRawParsedRows] = useState([]);
  const [skippedBlankCount, setSkippedBlankCount] = useState(0);
  const [parseError, setParseError] = useState('');
  const [formError, setFormError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef(null);
  const voucherRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const rows = useMemo(() => {
    const productByCode = new Map();
    const productByName = new Map();
    products.forEach((p) => {
      if (p.product_code) productByCode.set(normMatch(p.product_code), p);
      if (p.product_name) productByName.set(normMatch(p.product_name), p);
    });

    const seenProductBatches = new Set();

    return rawParsedRows.map((r) => {
      const matchedProduct =
        (r.pCode && productByCode.get(normMatch(r.pCode))) ||
        (r.pName && productByName.get(normMatch(r.pName))) ||
        null;

      const errs = [];
      if (!matchedProduct) {
        errs.push(products.length === 0 ? 'Loading products from workspace...' : 'Product not found in current workspace');
      } else if (r.batchNumber) {
        const batchKey = `${matchedProduct.id}::${normMatch(r.batchNumber)}`;
        if (seenProductBatches.has(batchKey)) {
          errs.push('Duplicate product + batch number in sheet');
        } else {
          seenProductBatches.add(batchKey);
        }
      }

      const numQty = Number(String(r.rawQtyStr).replace(/,/g, ''));
      if (!Number.isFinite(numQty) || numQty <= 0) {
        errs.push('Quantity must be greater than 0');
      }

      let isSubUnit = false;
      let calcQty = numQty;
      let displayUnit = r.unitTypeRaw || (matchedProduct?.unit || '');

      if (matchedProduct && Number.isFinite(numQty) && numQty > 0) {
        if (matchedProduct.sub_unit && matchedProduct.qty_per_box) {
          const subLower = matchedProduct.sub_unit.toLowerCase();
          const unitLower = r.unitTypeRaw.toLowerCase();
          const isLoose =
            unitLower &&
            (unitLower === subLower ||
              ['pcs', 'pc', 'piece', 'pieces', 'loose', 'roll', 'rolls', 'tube', 'tubes', 'bottle', 'bottles'].includes(unitLower)) &&
            unitLower !== (matchedProduct.unit || '').toLowerCase();

          if (isLoose) {
            isSubUnit = true;
            calcQty = numQty;
            displayUnit = matchedProduct.sub_unit;
          } else {
            isSubUnit = false;
            calcQty = numQty * Number(matchedProduct.qty_per_box);
            displayUnit = matchedProduct.unit;
          }
        } else {
          calcQty = numQty;
          displayUnit = matchedProduct.unit || r.unitTypeRaw || 'PCS';
        }

        if (!Number.isInteger(calcQty) || calcQty <= 0) {
          errs.push('Calculated quantity must be a whole number > 0');
        }
      }

      const mfd = toISODate(r.mfdRaw);
      if (!mfd.valid) errs.push('Invalid Manufacture Date (use DD/MM/YYYY)');

      const exp = toISODate(r.expRaw);
      if (!exp.valid) errs.push('Invalid Expiry Date (use DD/MM/YYYY)');

      return {
        _id: r._id,
        rowNumber: r.rowNumber,
        product_id: matchedProduct?.id || '',
        product_name: matchedProduct?.product_name || r.pName || r.pCode || '(Unknown)',
        product_code: matchedProduct?.product_code || r.pCode,
        raw_qty: r.rawQtyStr,
        display_unit: displayUnit,
        is_sub_unit: isSubUnit,
        quantity: calcQty,
        new_batch_number: r.batchNumber || null,
        manufacture_date: mfd.iso,
        expiry_date: exp.iso,
        errors: errs,
      };
    });
  }, [rawParsedRows, products]);

  if (!isOpen) return null;

  const handleFile = async (file) => {
    if (!file) return;
    setParseError('');
    setFormError('');
    setFileName(file.name);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setParseError('Excel file contains no sheets.');
        setRawParsedRows([]);
        setSkippedBlankCount(0);
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
      if (rawRows.length === 0) {
        setParseError('No rows found in the uploaded sheet.');
        setRawParsedRows([]);
        setSkippedBlankCount(0);
        return;
      }

      let skipped = 0;
      const parsed = [];

      rawRows.forEach((raw, idx) => {
        const rawQty = pickField(raw, ['quantity', 'qty', 'receivedqty', 'receivedquantity', 'boxes', 'pcs']);
        const rawQtyStr = String(rawQty ?? '').trim();

        // Skip rows where Quantity is blank or explicitly 0 (expected when using full pre-listed product template)
        if (rawQtyStr === '' || rawQtyStr === '0') {
          skipped += 1;
          return;
        }

        const pName = String(pickField(raw, ['productname', 'product', 'item', 'itemname', 'name'])).trim();
        const pCode = String(pickField(raw, ['productcode', 'code', 'sku'])).trim();
        const unitTypeRaw = String(pickField(raw, ['unittype', 'unit', 'uom'])).trim();
        const batchNumber = String(pickField(raw, ['batchnumber', 'batchno', 'batch', 'newbatchnumber'])).trim();
        const mfdRaw = pickField(raw, ['manufacturedate', 'mfddate', 'mfd', 'mfgdate']);
        const expRaw = pickField(raw, ['expirydate', 'expdate', 'expiry', 'exp']);

        parsed.push({
          _id: `${idx}-${Date.now()}`,
          rowNumber: idx + 2,
          pName,
          pCode,
          rawQtyStr,
          unitTypeRaw,
          batchNumber,
          mfdRaw,
          expRaw,
        });
      });

      setSkippedBlankCount(skipped);
      if (parsed.length === 0) {
        setParseError(
          'No rows with a Quantity > 0 were found. Enter Quantity next to the products you received and re-upload.'
        );
        setRawParsedRows([]);
        return;
      }

      setRawParsedRows(parsed);
    } catch (err) {
      setParseError(`Could not read file: ${err.message}`);
      setRawParsedRows([]);
      setSkippedBlankCount(0);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  };

  const removeRow = (id) => {
    setRawParsedRows((prev) => prev.filter((r) => r._id !== id));
  };

  const resetAll = () => {
    setFileName('');
    setRawParsedRows([]);
    setSkippedBlankCount(0);
    setParseError('');
    setFormError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const invalidCount = rows.filter((r) => r.errors.length > 0).length;
  const validRows = rows.filter((r) => r.errors.length === 0);
  const totalBaseQty = validRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);

  const handleUpload = async () => {
    setFormError('');
    if (!supplierId) {
      setFormError('Please select a Supplier.');
      return;
    }
    if (!receivedDate) {
      setFormError('Please select a Received Date.');
      return;
    }
    if (rows.length === 0 || invalidCount > 0) return;

    setUploading(true);
    try {
      const items = rows.map((r) => ({
        product_id: r.product_id,
        quantity: Number(r.quantity),
        existing_batch_id: null,
        new_batch_number: r.new_batch_number || null,
        manufacture_date: r.manufacture_date || null,
        expiry_date: r.expiry_date || null,
      }));

      const res = await api.post('/batches/bulk', {
        supplier_id: supplierId,
        received_date: receivedDate,
        reference_number: referenceNumber.trim() || undefined,
        party_name: partyName.trim() || undefined,
        items,
      });

      const voucherNumber = res.data?.voucherNumber || '';
      resetAll();
      setSupplierId('');
      setReferenceNumber('');
      setPartyName('');
      onSuccess?.({ count: items.length, voucherNumber });
      onClose();
    } catch (err) {
      setFormError(
        err.response?.data?.error?.message ||
          err.response?.data?.error ||
          'Failed to upload Material In entries'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Bulk Upload Material In (Excel)</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Download the pre-filled product sheet, enter quantities for received products, and upload everything as one voucher.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none px-2 py-1"
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {/* Voucher Details */}
          <div
            ref={voucherRef}
            onKeyDown={(e) => handleFormKeyDown(e, { formRef: voucherRef, onSubmit: handleUpload })}
            className="bg-gray-50 border border-gray-200 rounded-lg p-4"
          >
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-3">
              Voucher Details (Applied to all uploaded rows)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Supplier <span className="text-red-500">*</span>
                </label>
                <SearchableSelect
                  options={suppliers.map((s) => ({ value: s.id, label: s.customer_name }))}
                  value={supplierId}
                  onChange={(val) => {
                    setSupplierId(val);
                    setFormError('');
                  }}
                  placeholder="Select supplier..."
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Received Date <span className="text-red-500">*</span>
                </label>
                <DateInput
                  value={receivedDate}
                  onChange={(e) => {
                    setReceivedDate(e.target.value);
                    setFormError('');
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional reference no."
                  className="w-full px-3 py-2 border border-gray-300 bg-white rounded text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Party Name
                </label>
                <input
                  type="text"
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="Optional party name"
                  className="w-full px-3 py-2 border border-gray-300 bg-white rounded text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                />
              </div>
            </div>
          </div>

          {/* Demo template banner */}
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-gray-700 space-y-1">
              <div className="font-semibold text-gray-900 text-sm">
                Pre-filled System Products Sheet ({products.filter((p) => p.status !== 'inactive').length} products ready)
              </div>
              <div>
                Every active product in your system is pre-listed with its unit conversion. Simply fill in{' '}
                <span className="font-medium">Quantity</span> (and optional <span className="font-medium">Batch / Dates</span>) — blank rows are skipped automatically.
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadMaterialInDemoTemplate(products)}
              className="px-3.5 py-2 bg-white border border-yellow-500 text-gray-900 rounded-md hover:bg-yellow-100 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap self-start sm:self-center cursor-pointer"
            >
              <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download Demo Excel
            </button>
          </div>

          {/* File picker */}
          {rows.length === 0 ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                dragActive ? 'border-yellow-500 bg-yellow-50/50' : 'border-gray-300 hover:border-yellow-500 hover:bg-gray-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="hidden"
              />
              <svg className="w-10 h-10 text-gray-400 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="text-sm font-medium text-gray-700">
                Click to select or drag &amp; drop your filled Excel file
              </p>
              <p className="text-xs text-gray-400 mt-1">Supports .xlsx, .xls, and .csv</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 px-3 py-2 rounded-lg border border-gray-200">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-gray-800">{fileName}</span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">
                    {rows.length} {rows.length === 1 ? 'item' : 'items'} ({totalBaseQty} base qty)
                  </span>
                  {skippedBlankCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-gray-200 text-gray-700">
                      {skippedBlankCount} blank skipped
                    </span>
                  )}
                  {invalidCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">
                      {invalidCount} with errors
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">
                      Ready to save
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  className="text-xs text-gray-500 hover:text-gray-800 underline cursor-pointer"
                >
                  Choose another file
                </button>
              </div>

              <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-80">
                <table className="w-full text-xs text-left">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">Entered Qty</th>
                      <th className="px-3 py-2">Base Stock Qty</th>
                      <th className="px-3 py-2">Batch No.</th>
                      <th className="px-3 py-2">MFD / Expiry</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((r) => (
                      <tr key={r._id} className={r.errors.length > 0 ? 'bg-red-50/70' : 'hover:bg-gray-50'}>
                        <td className="px-3 py-2 text-gray-400">{r.rowNumber}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-gray-900">{r.product_name}</div>
                          {r.product_code && <div className="text-[11px] text-gray-400">{r.product_code}</div>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-gray-700">
                          {r.raw_qty} {r.display_unit}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-semibold text-gray-900">
                          {Number.isFinite(r.quantity) && r.quantity > 0 ? r.quantity : '—'}
                        </td>
                        <td className="px-3 py-2 text-gray-600">{r.new_batch_number || '—'}</td>
                        <td className="px-3 py-2 text-gray-500 whitespace-nowrap">
                          {r.manufacture_date || r.expiry_date
                            ? `${r.manufacture_date || '—'} / ${r.expiry_date || '—'}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2">
                          {r.errors.length > 0 ? (
                            <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                          ) : (
                            <span className="text-green-700 font-medium">OK</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(r._id)}
                            className="text-gray-400 hover:text-red-600 px-1"
                            title="Remove row"
                          >
                            &times;
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {parseError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
              {parseError}
            </div>
          )}

          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
              {formError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between gap-3">
          <span className="text-xs text-gray-400">Esc to close</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm border border-gray-300 bg-white text-gray-700 rounded-md hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading || rows.length === 0 || invalidCount > 0}
              className="px-5 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {uploading ? 'Saving...' : `Upload ${validRows.length} ${validRows.length === 1 ? 'Item' : 'Items'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
