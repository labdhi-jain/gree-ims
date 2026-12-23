import { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import api from '../services/api';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\d{7,15}$/;

const NAME_HEADER_KEYS = ['customername', 'name', 'customer', 'partyname', 'client', 'clientname', 'company', 'companyname'];
const PHONE_HEADER_KEYS = ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'contact', 'tel'];
const EMAIL_HEADER_KEYS = ['email', 'emailaddress', 'mail'];
const ADDRESS_HEADER_KEYS = ['address', 'location', 'city'];
const ALL_HEADER_KEYS = [...NAME_HEADER_KEYS, ...PHONE_HEADER_KEYS, ...EMAIL_HEADER_KEYS, ...ADDRESS_HEADER_KEYS];

const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function downloadCustomersDemoTemplate() {
  const sampleRows = [
    { 'Customer Name': 'Sample Traders Pvt Ltd', Phone: '', Email: '', Address: '' },
    { 'Customer Name': 'Sample Hardware Store', Phone: '', Email: '', Address: '' },
    { 'Customer Name': 'Sample Industrial Corp', Phone: '9876543210', Email: 'orders@sample.com', Address: 'Chennai' },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 32 }, // Customer Name
    { wch: 18 }, // Phone
    { wch: 26 }, // Email
    { wch: 36 }, // Address
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Customers');

  const guideRows = [
    ['Column', 'Required?', 'Notes'],
    ['Customer Name', 'Yes', 'Only required column — you can leave Phone, Email, and Address blank or omit those columns completely'],
    ['Phone', 'Optional', '7-15 digits if provided'],
    ['Email', 'Optional', 'Valid email address if provided'],
    ['Address', 'Optional', 'Customer / shipping address if available'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 75 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Reference Guide');

  XLSX.writeFile(wb, 'customers-bulk-template.xlsx');
}

export default function CustomerBulkUploadModal({ isOpen, onClose, onSuccess }) {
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

  const validateAndAnnotate = (parsedList) => {
    const seenNames = new Set();
    return parsedList.map((r) => {
      const errs = [];
      if (!r.customer_name) {
        errs.push('Customer Name is required');
      } else {
        const lower = r.customer_name.toLowerCase();
        if (seenNames.has(lower)) errs.push('Duplicate Customer Name in sheet');
        else seenNames.add(lower);
      }

      if (r.email && !EMAIL_REGEX.test(r.email)) {
        errs.push('Invalid email format');
      }
      if (r.phone && !PHONE_REGEX.test(r.phone)) {
        errs.push('Phone must be 7-15 digits');
      }

      return { ...r, errors: errs };
    });
  };

  const handleFile = async (file) => {
    if (!file) return;
    setParseError('');
    setServerErrors([]);
    setFileName(file.name);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setParseError('Excel file contains no sheets.');
        setRows([]);
        return;
      }

      const sheet = wb.Sheets[firstSheet];
      const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const nonEmptyMatrix = matrix.filter((row) => Array.isArray(row) && row.some((v) => String(v ?? '').trim() !== ''));

      if (nonEmptyMatrix.length === 0) {
        setParseError('No customer rows found in the uploaded sheet.');
        setRows([]);
        return;
      }

      const firstRow = nonEmptyMatrix[0];
      const hasKnownHeader = firstRow.some((cell) => ALL_HEADER_KEYS.includes(normalizeKey(cell)));

      let mapped = [];
      if (hasKnownHeader) {
        const headerRow = firstRow.map((h) => normalizeKey(h));
        const findCol = (candidates) => headerRow.findIndex((h) => candidates.includes(h));
        const nameIdx = findCol(NAME_HEADER_KEYS);
        const phoneIdx = findCol(PHONE_HEADER_KEYS);
        const emailIdx = findCol(EMAIL_HEADER_KEYS);
        const addressIdx = findCol(ADDRESS_HEADER_KEYS);

        const fallbackNameIdx = nameIdx >= 0 ? nameIdx : 0;
        const dataRows = nonEmptyMatrix.slice(1);

        if (dataRows.length === 0) {
          setParseError('No customer rows found below the header row.');
          setRows([]);
          return;
        }

        mapped = dataRows.map((row, idx) => ({
          _id: `${idx}-${Date.now()}`,
          rowNumber: idx + 2,
          customer_name: String(row[fallbackNameIdx] ?? '').trim(),
          phone: phoneIdx >= 0 ? String(row[phoneIdx] ?? '').trim() : '',
          email: emailIdx >= 0 ? String(row[emailIdx] ?? '').trim() : '',
          address: addressIdx >= 0 ? String(row[addressIdx] ?? '').trim() : '',
        }));
      } else {
        // Headerless single-column (or first-column name) sheet support
        mapped = nonEmptyMatrix.map((row, idx) => ({
          _id: `${idx}-${Date.now()}`,
          rowNumber: idx + 1,
          customer_name: String(row[0] ?? '').trim(),
          phone: '',
          email: '',
          address: '',
        }));
      }

      setRows(validateAndAnnotate(mapped));
    } catch {
      setParseError('Could not read Excel file. Please upload a valid .xlsx, .xls, or .csv file.');
      setRows([]);
    }
  };

  const removeRow = (id) => {
    setRows((prev) => validateAndAnnotate(prev.filter((r) => r._id !== id)));
  };

  const resetFile = () => {
    setFileName('');
    setRows([]);
    setParseError('');
    setServerErrors([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const invalidCount = rows.filter((r) => r.errors.length > 0).length;

  const handleUpload = async () => {
    if (rows.length === 0 || invalidCount > 0) return;
    setUploading(true);
    setServerErrors([]);
    setParseError('');
    try {
      const payload = rows.map((r) => ({
        rowNumber: r.rowNumber,
        customer_name: r.customer_name,
        phone: r.phone || null,
        email: r.email || null,
        address: r.address || null,
      }));
      const { data } = await api.post('/customers/bulk', { customers: payload });
      onSuccess?.(data);
      resetFile();
      onClose();
    } catch (err) {
      const data = err.response?.data;
      if (Array.isArray(data?.rowErrors) && data.rowErrors.length > 0) {
        setServerErrors(data.rowErrors);
        setParseError(data.error || 'Validation failed.');
      } else {
        setParseError(data?.error?.message || data?.error || 'Bulk upload failed');
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col relative z-10 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Bulk Upload Customers (Excel)</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Upload an Excel sheet with just Customer Name (Phone, Email, and Address are optional).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1 rounded"
            aria-label="Close"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
            <div className="text-xs text-gray-700 space-y-1">
              <p className="font-semibold text-gray-900 text-sm">Excel Template Format</p>
              <p>
                Required: <span className="font-medium">Customer Name*</span> &bull; Optional: <span className="font-medium">Phone</span>, <span className="font-medium">Email</span>, <span className="font-medium">Address</span>
              </p>
              <p className="text-gray-500">
                You can upload an Excel sheet containing only a list of customer names — no other column is required.
              </p>
            </div>
            <button
              type="button"
              onClick={downloadCustomersDemoTemplate}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-yellow-400 text-gray-800 hover:bg-yellow-100 rounded font-medium text-sm flex-shrink-0 shadow-sm transition-colors"
            >
              <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download Demo File
            </button>
          </div>

          {rows.length === 0 ? (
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
              <svg className="w-10 h-10 text-gray-400 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="text-sm font-medium text-gray-700">Click to choose an Excel file or drag & drop here</p>
              <p className="text-xs text-gray-400 mt-1">Supports .xlsx, .xls, and .csv files</p>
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
                <div className="flex items-center gap-3 text-sm">
                  <span className="font-medium text-gray-800">{fileName}</span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">
                    {rows.length} customer{rows.length !== 1 ? 's' : ''}
                  </span>
                  {invalidCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700">
                      {invalidCount} error{invalidCount !== 1 ? 's' : ''}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700">
                      Ready to upload
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetFile}
                  className="text-xs text-gray-500 hover:text-red-600 font-medium underline"
                >
                  Choose another file
                </button>
              </div>

              <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-80">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Row</th>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Customer Name</th>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Phone</th>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Email</th>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Address</th>
                      <th className="px-3 py-2 text-left font-medium text-gray-500 uppercase">Status</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {rows.map((r) => (
                      <tr key={r._id} className={r.errors.length > 0 ? 'bg-red-50' : 'hover:bg-gray-50'}>
                        <td className="px-3 py-2 text-gray-400 font-mono">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-medium text-gray-900">
                          {r.customer_name || <span className="text-red-500 italic">Missing</span>}
                        </td>
                        <td className="px-3 py-2 text-gray-600">{r.phone || '-'}</td>
                        <td className="px-3 py-2 text-gray-600">{r.email || '-'}</td>
                        <td className="px-3 py-2 text-gray-600">{r.address || '-'}</td>
                        <td className="px-3 py-2">
                          {r.errors.length > 0 ? (
                            <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                          ) : (
                            <span className="text-green-600 font-medium">OK</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(r._id)}
                            className="text-gray-400 hover:text-red-600"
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
            <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700 space-y-1">
              <p className="font-medium">{parseError}</p>
              {serverErrors.length > 0 && (
                <ul className="list-disc list-inside text-xs space-y-0.5">
                  {serverErrors.slice(0, 10).map((e, idx) => (
                    <li key={idx}>
                      Row {e.row} ({e.customer_name}): {e.error}
                    </li>
                  ))}
                  {serverErrors.length > 10 && (
                    <li>...and {serverErrors.length - 10} more error(s).</li>
                  )}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-between bg-gray-50">
          <span className="text-xs text-gray-400">Esc to close</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-gray-600 bg-white border border-gray-300 rounded hover:bg-gray-100 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading || rows.length === 0 || invalidCount > 0}
              className="px-5 py-2 bg-yellow-500 text-gray-900 font-semibold rounded hover:bg-yellow-600 disabled:opacity-50 text-sm transition-colors"
            >
              {uploading ? 'Uploading...' : `Upload ${rows.length > 0 ? rows.length : ''} Customer${rows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
