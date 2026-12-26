"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  refreshTokens,
  registerUser,
  signInWithGoogle,
} from "./api";
import { clearStoredTokens, getAccessToken, getRefreshToken } from "./storage";
import type { AuthUser, LoginPayload, RegisterPayload } from "./types";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  loginWithGoogle: (idToken: string) => Promise<AuthUser>;
  logout: (allSessions?: boolean) => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    const hasAccess = Boolean(getAccessToken());
    const hasRefresh = Boolean(getRefreshToken());
    if (!hasAccess && !hasRefresh) {
      setUser(null);
      return null;
    }

    try {
      if (!hasAccess && hasRefresh) {
        const refreshed = await refreshTokens();
        if (!refreshed) {
          setUser(null);
          return null;
        }
        setUser(refreshed.user);
        return refreshed.user;
      }

      const current = await fetchCurrentUser();
      setUser(current);
      return current;
    } catch {
      clearStoredTokens();
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshUser();
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  const login = useCallback(async (payload: LoginPayload) => {
    const data = await loginUser(payload);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const data = await registerUser(payload);
    setUser(data.user);
    return data.user;
  }, []);

  const loginWithGoogle = useCallback(async (idToken: string) => {
    const data = await signInWithGoogle(idToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async (allSessions = false) => {
    await logoutUser(allSessions);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      login,
      register,
      loginWithGoogle,
      logout,
      refreshUser,
    }),
    [user, isLoading, login, register, loginWithGoogle, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an <AuthProvider>.");
  }
  return ctx;
}
