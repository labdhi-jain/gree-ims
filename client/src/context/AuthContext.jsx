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
    sessionStorage.getItem('workspace_mode') === 'new' && sessionStorage.getItem('workspace_token') ? 'new' : 'old'
  );
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [pendingNewPrompt, setPendingNewPrompt] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const onWorkspaceLocked = () => {
      sessionStorage.removeItem('workspace_token');
      setPendingNewPrompt(true);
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
        if (storedMode === 'new' && wsToken) {
          setWorkspaceMode('new');
        } else {
          sessionStorage.setItem('workspace_mode', 'old');
          setWorkspaceMode('old');
        }
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('workspace_token');
        localStorage.removeItem('workspace_mode');
        sessionStorage.removeItem('workspace_token');
        sessionStorage.removeItem('workspace_mode');
        setToken(null);
        setUser(null);
        setWorkspaceMode('old');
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

    if (workspace === 'new' && workspaceToken) {
      sessionStorage.setItem('workspace_mode', 'new');
      sessionStorage.setItem('workspace_token', workspaceToken);
      setWorkspaceMode('new');
      setPendingNewPrompt(false);
    } else {
      sessionStorage.setItem('workspace_mode', 'old');
      sessionStorage.removeItem('workspace_token');
      setWorkspaceMode('old');
      setPendingNewPrompt(pendingWorkspace === 'new');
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

  const unlockNewWorkspace = async (adminPassword) => {
    const wasAlreadyNew = workspaceMode === 'new';
    const res = await api.post('/auth/unlock-new', { password: adminPassword });
    const { workspaceToken } = res.data;
    sessionStorage.setItem('workspace_mode', 'new');
    sessionStorage.setItem('workspace_token', workspaceToken);
    setWorkspaceMode('new');
    setPendingNewPrompt(false);
    if (!wasAlreadyNew) {
      clearSavedFilters();
      setWorkspaceEpoch((e) => e + 1);
      navigate('/ims');
    }
    return res.data;
  };

  const switchToOldWorkspace = async () => {
    try {
      await api.post('/auth/set-workspace', { mode: 'old' });
    } catch {}
    clearSavedFilters();
    sessionStorage.setItem('workspace_mode', 'old');
    sessionStorage.removeItem('workspace_token');
    setWorkspaceMode('old');
    setPendingNewPrompt(false);
    setWorkspaceEpoch((e) => e + 1);
    navigate('/ims');
  };

  const dismissPendingNewPrompt = async () => {
    try {
      await api.post('/auth/set-workspace', { mode: 'old' });
    } catch {}
    sessionStorage.setItem('workspace_mode', 'old');
    sessionStorage.removeItem('workspace_token');
    setWorkspaceMode('old');
    setPendingNewPrompt(false);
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
    setWorkspaceMode('old');
    setPendingNewPrompt(false);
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
        pendingNewPrompt,
        login,
        logout,
        unlockNewWorkspace,
        switchToOldWorkspace,
        dismissPendingNewPrompt,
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
