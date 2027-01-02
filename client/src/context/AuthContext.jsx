import { createContext, useContext, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { hasImsAccess, hasDispatchAccess } from '../utils/erpAccess';

const AuthContext = createContext(null);

const FILTER_STORAGE_KEYS = ['mi_filters', 'mo_filters', 'products_filters', 'report_filters'];
const clearSavedFilters = () => {
  FILTER_STORAGE_KEYS.forEach((k) => sessionStorage.removeItem(k));
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [workspaceMode, setWorkspaceMode] = useState(
    sessionStorage.getItem('workspace_mode') === 'old' && sessionStorage.getItem('workspace_token') ? 'old' : 'new'
  );
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [pendingOldPrompt, setPendingOldPrompt] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const onWorkspaceLocked = () => {
      sessionStorage.removeItem('workspace_token');
      setPendingOldPrompt(true);
    };
    window.addEventListener('workspace-locked', onWorkspaceLocked);
    return () => window.removeEventListener('workspace-locked', onWorkspaceLocked);
  }, []);

  useEffect(() => {
    const validateToken = async () => {
      const storedToken = localStorage.getItem('token');
      if (!storedToken) {
        setLoading(false);
        return;
      }
      try {
        const res = await api.get('/auth/me');
        setUser(res.data);
        setToken(storedToken);
        const wsToken = sessionStorage.getItem('workspace_token');
        const storedMode = sessionStorage.getItem('workspace_mode');
        if (storedMode === 'old' && wsToken) {
          setWorkspaceMode('old');
        } else {
          sessionStorage.setItem('workspace_mode', 'new');
          sessionStorage.removeItem('workspace_token');
          setWorkspaceMode('new');
        }
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('workspace_token');
        localStorage.removeItem('workspace_mode');
        sessionStorage.removeItem('workspace_token');
        sessionStorage.removeItem('workspace_mode');
        setToken(null);
        setUser(null);
        setWorkspaceMode('new');
      } finally {
        setLoading(false);
      }
    };
    validateToken();
  }, []);

  const login = async (email, password, targetModule = null) => {
    const res = await api.post('/auth/login', { email, password });
    const { token: newToken, user: userData, workspace, workspaceToken, pendingWorkspace } = res.data;
    clearSavedFilters();
    localStorage.setItem('token', newToken);
    localStorage.removeItem('workspace_mode');
    localStorage.removeItem('workspace_token');

    if (workspace === 'old' && workspaceToken) {
      sessionStorage.setItem('workspace_mode', 'old');
      sessionStorage.setItem('workspace_token', workspaceToken);
      setWorkspaceMode('old');
      setPendingOldPrompt(false);
    } else {
      sessionStorage.setItem('workspace_mode', 'new');
      sessionStorage.removeItem('workspace_token');
      setWorkspaceMode('new');
      setPendingOldPrompt(pendingWorkspace === 'old');
    }

    setToken(newToken);
    setUser(userData);
    setWorkspaceEpoch((e) => e + 1);

    const canIms = hasImsAccess(userData);
    const canDispatch = hasDispatchAccess(userData);

    if (targetModule === 'dispatch' && canDispatch) {
      navigate('/dispatch');
    } else if (targetModule === 'ims' && canIms) {
      navigate('/ims');
    } else if (canIms && !canDispatch) {
      navigate('/ims');
    } else if (canDispatch && !hasImsAccess(userData)) {
      navigate('/dispatch');
    } else {
      navigate('/');
    }
  };

  const unlockOldWorkspace = async (adminPassword) => {
    const wasAlreadyOld = workspaceMode === 'old';
    const res = await api.post('/auth/unlock-old', { password: adminPassword });
    const { workspaceToken } = res.data;
    sessionStorage.setItem('workspace_mode', 'old');
    sessionStorage.setItem('workspace_token', workspaceToken);
    setWorkspaceMode('old');
    setPendingOldPrompt(false);
    if (!wasAlreadyOld) {
      clearSavedFilters();
      setWorkspaceEpoch((e) => e + 1);
      navigate('/ims');
    }
    return res.data;
  };

  const switchToNewWorkspace = async () => {
    try {
      await api.post('/auth/set-workspace', { mode: 'new' });
    } catch {}
    clearSavedFilters();
    sessionStorage.setItem('workspace_mode', 'new');
    sessionStorage.removeItem('workspace_token');
    setWorkspaceMode('new');
    setPendingOldPrompt(false);
    setWorkspaceEpoch((e) => e + 1);
    navigate('/ims');
  };

  const dismissPendingOldPrompt = async () => {
    try {
      await api.post('/auth/set-workspace', { mode: 'new' });
    } catch {}
    sessionStorage.setItem('workspace_mode', 'new');
    sessionStorage.removeItem('workspace_token');
    setWorkspaceMode('new');
    setPendingOldPrompt(false);
    setWorkspaceEpoch((e) => e + 1);
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {}
    localStorage.removeItem('token');
    localStorage.removeItem('workspace_token');
    localStorage.removeItem('workspace_mode');
    sessionStorage.removeItem('workspace_token');
    sessionStorage.removeItem('workspace_mode');
    setToken(null);
    setUser(null);
    setWorkspaceMode('new');
    setPendingOldPrompt(false);
    navigate('/login');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        workspaceMode,
        workspaceEpoch,
        pendingOldPrompt,
        login,
        logout,
        unlockOldWorkspace,
        switchToNewWorkspace,
        dismissPendingOldPrompt,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
