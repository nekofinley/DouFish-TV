import { useCallback, useEffect, useState } from 'react';
import { fetchAuthStatus, logoutAuth } from '../api/client';
import type { AuthStatus, AuthUser } from '../types/douyu';

const EMPTY_AUTH: AuthStatus = {
  loggedIn: false,
  user: null,
};

export function useAuth() {
  const [auth, setAuth] = useState<AuthStatus>(EMPTY_AUTH);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuth(status);
    } catch {
      // Keep current auth state on transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const applyUser = useCallback((user: AuthUser) => {
    setAuth({
      loggedIn: true,
      user,
      updatedAt: Date.now(),
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      const next = await logoutAuth();
      setAuth(next);
    } catch {
      setAuth(EMPTY_AUTH);
    }
  }, []);

  const authKey = auth.loggedIn ? auth.user?.uid || 'in' : 'out';

  return {
    auth,
    authKey,
    loading,
    refreshAuth,
    applyUser,
    logout,
  };
}
