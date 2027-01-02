import { useState, useEffect, useRef } from 'react';
import api from '../services/api';
import { handleFormKeyDown } from '../utils/formKeyboard';
import TransporterBulkUploadModal, { downloadTransportersDemoTemplate } from '../components/TransporterBulkUploadModal';

export default function DispatchTransporters() {
  const addFormRef = useRef(null);
  const editFormRef = useRef(null);

  const [transporters, setTransporters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [newShowOnHome, setNewShowOnHome] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [editing, setEditing] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3000);
  };

  const loadTransporters = async () => {
    setLoading(true);
    try {
      const res = await api.get('/dispatch/transporters');
      setTransporters(res.data || []);
    } catch {
      setTransporters([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransporters();
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && editing) setEditing(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing]);

  const handleAdd = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Transporter name is required.');
      return;
    }

    setAdding(true);
    try {
      await api.post('/dispatch/transporters', { name: trimmed, show_on_home: newShowOnHome });
      setNewName('');
      setNewShowOnHome(false);
      showToast('Transporter added');
      loadTransporters();
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to add transporter');
    } finally {
      setAdding(false);
    }
  };

  const handleToggleActive = async (t) => {
    setError('');
    try {
      await api.put(`/dispatch/transporters/${t.id}`, { is_active: !t.is_active });
      showToast(t.is_active ? `${t.name} deactivated` : `${t.name} activated`);
      loadTransporters();
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to update transporter status');
    }
  };

  const handleToggleHomeTab = async (t) => {
    setError('');
    const nextVal = !(t.show_on_home !== false);
    try {
      await api.put(`/dispatch/transporters/${t.id}`, { show_on_home: nextVal });
      showToast(nextVal ? `${t.name} shown on Home tab` : `${t.name} hidden from Home tab`);
      loadTransporters();
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to update Home tab setting');
    }
  };

  const handleRename = async (e) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    const trimmed = editing.name.trim();
    if (!trimmed) {
      setError('Transporter name cannot be empty.');
      return;
    }

    setEditSaving(true);
    try {
      await api.put(`/dispatch/transporters/${editing.id}`, { name: trimmed });
      setEditing(null);
      showToast('Transporter updated');
      loadTransporters();
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to rename transporter');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (t) => {
    setError('');
    if (!window.confirm(`Delete transporter "${t.name}"?`)) return;
    try {
      await api.delete(`/dispatch/transporters/${t.id}`);
      showToast('Transporter deleted');
      loadTransporters();
    } catch (err) {
      setError(err.response?.data?.error?.message || err.response?.data?.error || 'Failed to delete transporter');
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium">
          {toast}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Transporters</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Manage transport companies shown as tabs and selectable options in Dispatch Management
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={downloadTransportersDemoTemplate}
            className="px-3 py-2 border border-gray-300 bg-white text-gray-700 rounded hover:bg-gray-50 transition-colors text-sm font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Demo Excel
          </button>
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="px-4 py-2 border border-yellow-500 bg-yellow-50 text-gray-900 rounded hover:bg-yellow-100 transition-colors font-medium text-sm cursor-pointer"
          >
            Bulk Upload Excel
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded text-sm">
          {error}
        </div>
      )}

      {/* Add Form */}
      <form
        ref={addFormRef}
        onSubmit={handleAdd}
        onKeyDown={(e) => handleFormKeyDown(e, { formRef: addFormRef })}
        className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
      >
        <div className="flex-1">
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Add New Transporter
          </label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. SafeExpress"
            className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 px-2 py-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={newShowOnHome}
            onChange={(e) => setNewShowOnHome(e.target.checked)}
            className="h-4 w-4 accent-yellow-500 rounded cursor-pointer"
          />
          <span>Show on Home Tab</span>
        </label>
        <button
          type="submit"
          disabled={adding}
          className="px-5 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
        >
          {adding ? 'Adding...' : '+ Add Transporter'}
        </button>
      </form>

      {/* Table */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Transporter Name</th>
              <th className="px-4 py-3">Show on Home Tab</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-400">
                  Loading transporters...
                </td>
              </tr>
            ) : transporters.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-400">
                  No transporters configured.
                </td>
              </tr>
            ) : (
              transporters.map((t) => {
                const onHome = t.show_on_home !== false;
                return (
                <tr key={t.id} className="hover:bg-gray-50/70">
                  <td className="px-4 py-3 font-medium text-gray-900">{t.name}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleToggleHomeTab(t)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                        onHome
                          ? 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                          : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                      }`}
                      title="Toggle visibility as a tab on Dispatch Register"
                    >
                      <span className={`w-2 h-2 rounded-full ${onHome ? 'bg-blue-600' : 'bg-gray-400'}`} />
                      {onHome ? 'Shown on Home' : 'Hidden'}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                        t.is_active
                          ? 'bg-green-100 text-green-700'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {t.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...t })}
                      className="text-xs font-medium text-yellow-600 hover:underline cursor-pointer"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(t)}
                      className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      {t.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(t)}
                      className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <TransporterBulkUploadModal
        isOpen={bulkOpen}
        onClose={() => setBulkOpen(false)}
        existingTransporters={transporters}
        onSuccess={(res) => {
          showToast(res?.message || 'Transporters uploaded successfully');
          loadTransporters();
        }}
      />

      {/* Rename Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-gray-800 mb-3">Rename Transporter</h3>
            <form
              ref={editFormRef}
              onSubmit={handleRename}
              onKeyDown={(e) => handleFormKeyDown(e, { formRef: editFormRef })}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Transporter Name
                </label>
                <input
                  type="text"
                  autoFocus
                  value={editing.name}
                  onChange={(e) => setEditing((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-yellow-500"
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 text-sm font-semibold bg-yellow-500 hover:bg-yellow-600 text-gray-900 rounded-md disabled:opacity-50"
                >
                  {editSaving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
