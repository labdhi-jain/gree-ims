import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasImsAccess, canDispatchDelete } from '../utils/erpAccess';

export default function DispatchLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const isAdminTransporter = canDispatchDelete(user);
  const showImsSwitch = hasImsAccess(user);

  const navItems = [
    {
      to: '/dispatch',
      label: 'Dispatch Register',
      end: true,
      icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
    },
    {
      to: '/dispatch/messages',
      label: 'Final Messages',
      end: false,
      icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
    },
    {
      to: '/dispatch/pending',
      label: 'Pending Data',
      end: false,
      icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
    },
    ...(isAdminTransporter
      ? [
          {
            to: '/dispatch/transporters',
            label: 'Transporters',
            end: false,
            icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4',
          },
        ]
      : []),
  ];

  return (
    <div className="flex h-screen bg-gray-100">
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          ${collapsed ? 'md:w-16' : 'md:w-64'}
          fixed inset-y-0 left-0 z-50 w-64
          transform transition-transform duration-300 md:transition-all md:duration-300
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
          md:translate-x-0 md:relative md:flex
          text-white flex flex-col
        `}
        style={{ backgroundColor: '#2057A5' }}
      >
        <div className="p-3 border-b border-white/20 flex items-center gap-2">
          <img src="/gree-logo.png" alt="GREE" className="h-9 w-9 object-contain flex-shrink-0" />
          {!collapsed && (
            <>
              <img src="/gree-favicon.png" alt="GREE Man" className="h-9 w-9 object-contain flex-shrink-0" />
              <div className="overflow-hidden">
                <div className="text-sm font-bold text-yellow-400 leading-tight">GREE Marketing</div>
                <div className="text-[10px] text-blue-200 leading-tight">Dispatch Management</div>
              </div>
            </>
          )}
        </div>

        {user && !collapsed && (
          <div className="px-4 py-2 border-b border-white/20">
            <div className="text-sm font-medium text-white truncate">{user.name}</div>
            <div className="text-[10px] text-blue-200 capitalize">{user.role.replace('_', ' ')}</div>
          </div>
        )}

        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden md:block mx-auto my-2 p-1.5 rounded hover:bg-white/15 text-blue-200 hover:text-white transition-colors"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            {collapsed ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 5l7 7-7 7M5 5l7 7-7 7" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            )}
          </svg>
        </button>

        <nav className={`flex-1 ${collapsed ? 'px-2' : 'px-4'} space-y-1 overflow-y-auto`}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded transition-colors ${
                  collapsed ? 'justify-center' : ''
                } ${
                  isActive
                    ? 'bg-yellow-500 text-gray-900 font-semibold'
                    : 'text-blue-100 hover:bg-white/15 hover:text-white'
                }`
              }
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
              </svg>
              {!collapsed && <span>{item.label}</span>}
            </NavLink>
          ))}

          {showImsSwitch && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); navigate('/ims'); }}
              title={collapsed ? 'Switch to Inventory Management' : undefined}
              className={`flex items-center gap-3 px-3 py-2 rounded w-full text-blue-100 hover:bg-white/15 hover:text-white transition-colors mt-4 border border-white/20 ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 flex-shrink-0 text-yellow-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
              </svg>
              {!collapsed && <span className="text-xs font-medium">Inventory System &rarr;</span>}
            </button>
          )}
        </nav>

        <div className={`${collapsed ? 'px-2' : 'px-4'} py-2 border-t border-white/20`}>
          <button
            onClick={logout}
            title={collapsed ? 'Logout' : undefined}
            className={`flex items-center gap-3 px-3 py-2 rounded w-full text-blue-100 hover:bg-white/15 hover:text-white transition-colors ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            {!collapsed && <span>Logout</span>}
          </button>
        </div>

        {!collapsed && (
          <div className="p-4 border-t border-white/20 text-[10px] text-blue-200 leading-tight">
            GREE Marketing India LLP<br />
            Chennai – 600 001
          </div>
        )}
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white shadow px-3 py-2 md:px-6 md:py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-1.5 rounded text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
              aria-label="Open menu"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h1 className="text-base md:text-xl font-semibold text-gray-800 truncate">
              Dispatch Management
            </h1>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded transition-colors"
              title="All ERP Apps"
            >
              ERP Home
            </button>
            {showImsSwitch && (
              <button
                type="button"
                onClick={() => navigate('/ims')}
                className="px-3 py-1.5 text-xs font-semibold text-white rounded transition-colors hidden sm:inline-flex items-center gap-1"
                style={{ backgroundColor: '#2057A5' }}
              >
                Inventory System &rarr;
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-auto p-3 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
