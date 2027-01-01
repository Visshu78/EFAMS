import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  clearAuthSession,
  getStoredAccessToken,
  storeAuthSession,
} from '../lib/api';
import { UserSummary } from '../types/models';

interface AuthContextValue {
  user: UserSummary | null;
  loading: boolean;
  login: (
    username: string,
    password: string,
    captchaId?: string,
    captchaAnswer?: string
  ) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSummary | null>(() => {
    const cached = sessionStorage.getItem('efams_user');
    return cached ? JSON.parse(cached) : null;
  });
  const [loading, setLoading] = useState<boolean>(true);

  const refreshProfile = async () => {
    const token = getStoredAccessToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<UserSummary>('/auth/me');
      setUser(me);
      sessionStorage.setItem('efams_user', JSON.stringify(me));
    } catch {
      clearAuthSession();
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshProfile();
    const onUnauth = () => {
      clearAuthSession();
      setUser(null);
    };
    window.addEventListener('efams:unauthorized', onUnauth);
    return () => window.removeEventListener('efams:unauthorized', onUnauth);
  }, []);

  const login = async (
    username: string,
    password: string,
    captchaId?: string,
    captchaAnswer?: string
  ): Promise<UserSummary> => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        captcha_id: captchaId,
        captcha_answer: captchaAnswer,
      }),
    });
    storeAuthSession(data.access_token, data.refresh_token, data.user);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore logout error if token already expired
    } finally {
      clearAuthSession();
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
