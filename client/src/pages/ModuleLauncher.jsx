import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasImsAccess, hasDispatchAccess } from '../utils/erpAccess';

export default function ModuleLauncher() {
  const { user, logout, loading } = useAuth();
  const navigate = useNavigate();

  const canIms = user ? hasImsAccess(user) : true;
  const canDispatch = user ? hasDispatchAccess(user) : true;

  const openModule = (mod) => {
    if (!user) {
      navigate(`/login?module=${mod}`);
      return;
    }
    if (mod === 'ims' && canIms) {
      navigate('/ims');
    } else if (mod === 'dispatch' && canDispatch) {
      navigate('/dispatch');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <span className="text-gray-500 text-sm">Loading...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-yellow-50/40 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-gray-200 px-4 sm:px-8 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/gree-logo.png" alt="GREE" className="h-9 w-9 object-contain" />
          <img src="/gree-favicon.png" alt="GREE Man" className="h-9 w-9 object-contain" />
          <div>
            <div className="text-base font-bold text-gray-900 leading-tight">GREE Marketing ERP</div>
            <div className="text-xs text-gray-500">Inventory & Dispatch Operations</div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <div className="text-right hidden sm:block">
                <div className="text-sm font-medium text-gray-800">{user.name}</div>
                <div className="text-[11px] text-gray-400 capitalize">{user.role.replace('_', ' ')}</div>
              </div>
              <button
                type="button"
                onClick={logout}
                className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded transition-colors"
              >
                Logout
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="px-4 py-1.5 text-sm font-semibold bg-yellow-500 text-gray-900 hover:bg-yellow-600 rounded transition-colors"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Center Cards */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-10">
        <div className="text-center max-w-xl mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Select Workspace
          </h1>
          <p className="text-sm text-gray-500 mt-2">
            {user
              ? 'Choose a system to open. Admins and authorized users can switch between systems anytime without logging out.'
              : 'Choose a system below to sign in and continue.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-4xl">
          {/* Card 1: Inventory Management System */}
          <button
            type="button"
            disabled={user && !canIms}
            onClick={() => openModule('ims')}
            className={`group text-left bg-white rounded-xl border p-6 sm:p-8 shadow-sm transition-all flex flex-col justify-between ${
              user && !canIms
                ? 'border-gray-200 opacity-55 cursor-not-allowed'
                : 'border-gray-200 hover:border-blue-500 hover:shadow-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-white" style={{ backgroundColor: '#2057A5' }}>
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                  </svg>
                </div>
                {user && !canIms ? (
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500">
                    No Access
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 group-hover:bg-blue-100 transition-colors">
                    {user ? 'Open →' : 'Sign In →'}
                  </span>
                )}
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">Inventory Management System</h2>
              <p className="text-sm text-gray-500 leading-relaxed">
                Manage products, batches, material in, material out invoices, live stock reports, and low stock alerts.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap gap-2 text-xs text-gray-400">
              <span>Products & Batches</span>
              <span>&bull;</span>
              <span>Material In / Out</span>
              <span>&bull;</span>
              <span>Stock Reports</span>
            </div>
          </button>

          {/* Card 2: Dispatch Management */}
          <button
            type="button"
            disabled={user && !canDispatch}
            onClick={() => openModule('dispatch')}
            className={`group text-left bg-white rounded-xl border p-6 sm:p-8 shadow-sm transition-all flex flex-col justify-between ${
              user && !canDispatch
                ? 'border-gray-200 opacity-55 cursor-not-allowed'
                : 'border-gray-200 hover:border-yellow-500 hover:shadow-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-yellow-500'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-xl bg-yellow-500 flex items-center justify-center text-gray-900">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0" />
                  </svg>
                </div>
                {user && !canDispatch ? (
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500">
                    No Access
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-yellow-50 text-yellow-800 group-hover:bg-yellow-100 transition-colors">
                    {user ? 'Open →' : 'Sign In →'}
                  </span>
                )}
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">Dispatch Management</h2>
              <p className="text-sm text-gray-500 leading-relaxed">
                Instant transport data entry, LR & invoice tracking across transporters, and one-click customer WhatsApp messages.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap gap-2 text-xs text-gray-400">
              <span>Quick Entry</span>
              <span>&bull;</span>
              <span>Transporter Tabs</span>
              <span>&bull;</span>
              <span>Final Messages</span>
            </div>
          </button>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-gray-400">
        GREE Marketing India LLP &mdash; Chennai &bull; Quality you can trust
      </footer>
    </div>
  );
}
