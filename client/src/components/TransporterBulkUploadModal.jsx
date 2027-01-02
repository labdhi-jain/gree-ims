import { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import api from '../services/api';

const NAME_HEADER_KEYS = ['transportername', 'transporter', 'transportname', 'transport', 'name', 'company', 'companyname'];
const HOME_TAB_HEADER_KEYS = ['showonhometab', 'hometab', 'showonhome', 'showtab', 'hometabvisibility', 'tab'];
const ALL_HEADER_KEYS = [...NAME_HEADER_KEYS, ...HOME_TAB_HEADER_KEYS];

const normalizeKey = (k) => String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const parseYesNo = (raw) => {
  if (typeof raw === 'boolean') return { valid: true, value: raw };
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '' || s === 'no' || s === 'n' || s === 'false' || s === '0' || s === 'hidden') {
    return { valid: true, value: false };
  }
  if (s === 'yes' || s === 'y' || s === 'true' || s === '1' || s === 'show' || s === 'shown') {
    return { valid: true, value: true };
  }
  return { valid: false, value: false };
};

export function downloadTransportersDemoTemplate() {
  const sampleRows = [
    { 'Transporter Name': 'Pragathi', 'Show on Home Tab': 'Yes' },
    { 'Transporter Name': 'VRL', 'Show on Home Tab': 'Yes' },
    { 'Transporter Name': 'Pon Pure', 'Show on Home Tab': 'Yes' },
    { 'Transporter Name': 'ABT', 'Show on Home Tab': 'Yes' },
    { 'Transporter Name': 'CXL Logistics', 'Show on Home Tab': 'Yes' },
    { 'Transporter Name': 'SafeExpress', 'Show on Home Tab': 'No' },
    { 'Transporter Name': 'Others', 'Show on Home Tab': 'Yes' },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 30 }, // Transporter Name
    { wch: 20 }, // Show on Home Tab
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Transporters');

  const guideRows = [
    ['Column', 'Required?', 'Notes'],
    ['Transporter Name', 'Yes', 'Only required column — you can also upload a simple 1-column list of transporter names'],
    ['Show on Home Tab', 'Optional', 'Yes or No (defaults to No if blank). Transporters with Yes appear as tabs on Dispatch Register'],
  ];
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 78 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Reference Guide');

  XLSX.writeFile(wb, 'transporters-bulk-template.xlsx');
}

export default function TransporterBulkUploadModal({
  isOpen,
  onClose,
  onSuccess,
  existingTransporters = [],
}) {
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

  const existingSet = new Set(
    existingTransporters.map((t) => String(t.name || '').trim().toLowerCase()).filter(Boolean)
  );

  const validateAndAnnotate = (parsedList) => {
    const seenNames = new Set();
    return parsedList.map((r) => {
      const errs = [];
      let alreadyExists = false;

      if (!r.name) {
        errs.push('Transporter Name is required');
      } else if (r.name.length > 100) {
        errs.push('Name must be <= 100 characters');
      } else {
        const lower = r.name.toLowerCase();
        if (seenNames.has(lower)) {
          errs.push('Duplicate Transporter Name in sheet');
        } else {
          seenNames.add(lower);
          if (existingSet.has(lower)) {
            alreadyExists = true;
          }
        }
      }

      if (!r.homeValid) {
        errs.push('Show on Home Tab must be Yes or No');
      }

      return { ...r, alreadyExists, errors: errs };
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
      const nonEmptyMatrix = matrix.filter(
        (row) => Array.isArray(row) && row.some((v) => String(v ?? '').trim() !== '')
      );

      if (nonEmptyMatrix.length === 0) {
        setParseError('No transporter rows found in the uploaded sheet.');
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
        const homeIdx = findCol(HOME_TAB_HEADER_KEYS);

        const fallbackNameIdx = nameIdx >= 0 ? nameIdx : 0;
        const dataRows = nonEmptyMatrix.slice(1);
        if (dataRows.length === 0) {
          setParseError('No transporter rows found below the header row.');
          setRows([]);
          return;
        }

        mapped = dataRows.map((row, idx) => {
          const homeParsed = parseYesNo(homeIdx >= 0 ? row[homeIdx] : '');
          return {
            _id: `${idx}-${Date.now()}`,
            rowNumber: idx + 2,
            name: String(row[fallbackNameIdx] ?? '').trim(),
            show_on_home: homeParsed.value,
            homeValid: homeParsed.valid,
          };
        });
      } else {
        // Headerless single-column list of transporter names
        mapped = nonEmptyMatrix.map((row, idx) => ({
          _id: `${idx}-${Date.now()}`,
          rowNumber: idx + 1,
          name: String(row[0] ?? '').trim(),
          show_on_home: false,
          homeValid: true,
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

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  };

  const invalidCount = rows.filter((r) => r.errors.length > 0).length;
  const newRows = rows.filter((r) => r.errors.length === 0 && !r.alreadyExists);
  const existingSkipCount = rows.filter((r) => r.errors.length === 0 && r.alreadyExists).length;

  const handleUpload = async () => {
    if (rows.length === 0 || invalidCount > 0 || newRows.length === 0) return;
    setUploading(true);
    setServerErrors([]);
    setParseError('');
    try {
      const payload = rows.map((r) => ({
        rowNumber: r.rowNumber,
        name: r.name,
        show_on_home: r.show_on_home,
      }));
      const res = await api.post('/dispatch/transporters/bulk', { transporters: payload });
      resetFile();
      onSuccess?.(res.data);
      onClose();
    } catch (err) {
      const data = err.response?.data;
      if (Array.isArray(data?.rowErrors) && data.rowErrors.length > 0) {
        setServerErrors(data.rowErrors);
      } else {
        setParseError(data?.error?.message || data?.error || 'Failed to upload transporters.');
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-gray-800">Bulk Upload Transporters (Excel)</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Upload a list of transport companies in one click (optional Yes/No for Home Tab visibility).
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
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-gray-700 space-y-1">
              <div className="font-semibold text-gray-900 text-sm">Excel Template Format</div>
              <div>
                Columns: <span className="font-medium">Transporter Name *</span>,{' '}
                <span className="font-medium">Show on Home Tab (Yes / No)</span>. You can also upload a single-column Excel list of names.
              </div>
            </div>
            <button
              type="button"
              onClick={downloadTransportersDemoTemplate}
              className="px-3.5 py-2 bg-white border border-yellow-500 text-gray-900 rounded-md hover:bg-yellow-100 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap self-start sm:self-center cursor-pointer"
            >
              <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download Demo File
            </button>
          </div>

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
                Click to select or drag &amp; drop your Excel / CSV file
              </p>
              <p className="text-xs text-gray-400 mt-1">Supports .xlsx, .xls, and .csv</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 px-3 py-2 rounded-lg border border-gray-200">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-gray-800">{fileName}</span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">
                    {newRows.length} new to add
                  </span>
                  {existingSkipCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      {existingSkipCount} already exist (skipped)
                    </span>
                  )}
                  {invalidCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">
                      {invalidCount} with errors
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetFile}
                  className="text-xs text-gray-500 hover:text-gray-800 underline cursor-pointer"
                >
                  Choose another file
                </button>
              </div>

              <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-72">
                <table className="w-full text-xs text-left">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Transporter Name</th>
                      <th className="px-3 py-2">Show on Home Tab</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((r) => (
                      <tr
                        key={r._id}
                        className={
                          r.errors.length > 0
                            ? 'bg-red-50/70'
                            : r.alreadyExists
                            ? 'bg-amber-50/50'
                            : 'hover:bg-gray-50'
                        }
                      >
                        <td className="px-3 py-2 text-gray-400">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-medium text-gray-900">{r.name || '(empty)'}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium ${
                              r.show_on_home
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {r.show_on_home ? 'Yes' : 'No'}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {r.errors.length > 0 ? (
                            <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                          ) : r.alreadyExists ? (
                            <span className="text-amber-700 font-medium">Already exists (will skip)</span>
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

          {serverErrors.length > 0 && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs space-y-1">
              {serverErrors.map((e, i) => (
                <div key={i}>
                  Row {e.row} ({e.name}): {e.error}
                </div>
              ))}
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
              disabled={uploading || rows.length === 0 || invalidCount > 0 || newRows.length === 0}
              className="px-5 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {uploading ? 'Uploading...' : `Upload ${newRows.length} ${newRows.length === 1 ? 'Transporter' : 'Transporters'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
