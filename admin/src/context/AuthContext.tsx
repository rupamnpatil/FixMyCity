import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isAxiosError } from 'axios';
import client from '../services/api';
import { clearSessionStorage, demoMode, sessionKeys, sessionStore, writeSessionStorage } from '../services/config';
import { isReportCategory, readReportPosition } from '../utils/civicConstants';

type User = {
  id?: string;
  _id?: string;
  name: string;
  email: string;
  phone?: string;
  role: 'citizen' | 'admin';
  authorityId?: { _id: string; name: string; department?: string } | null;
  jurisdictionId?: string | null;
  jurisdiction?: { name: string; type: 'state' | 'district' | 'municipality' } | null;
  reportCategories?: string[] | null;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  smsVerificationAvailable?: boolean;
};
export type Residence = { address: string; wardId: string | null; emailAlerts: boolean };
type SignUp = { name: string; email: string; phone?: string; password: string; cfTurnstileToken?: string; residence?: Residence };
type SignedIn = { token: string; user: User };
type Auth = {
  user: User | null;
  sessionToken: string | null;
  loading: boolean;
  login: (email: string, password: string, remember?: boolean) => Promise<User>;
  register: (fields: SignUp) => Promise<User>;
  updateUser: (update: Partial<User>) => void;
  refreshMe: () => Promise<User>;
  logout: () => void;
  persistSession: (token: string, user: User) => void;
};

const AuthContext = createContext<Auth | null>(null);
export function homeFor(role: User['role'], action?: 'report' | 'track', category?: unknown, location?: { lat?: unknown; lng?: unknown }) {
  if (role !== 'citizen') return '/admin';
  if (action === 'report') {
    const params = new URLSearchParams();
    if (isReportCategory(category)) params.set('category', String(category));
    const position = readReportPosition(location?.lat, location?.lng);
    if (position) {
      params.set('lat', String(position[0]));
      params.set('lng', String(position[1]));
    }
    return params.size ? '/app/report?' + params : '/app/report';
  }
  if (action === 'track') return '/app/my-reports';
  return '/app/feed';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let store = sessionStore();
    const token = store.getItem(sessionKeys.token);
    const saved = store.getItem(sessionKeys.user);
    const controller = new AbortController();
    if (!saved || !token) {
      clearSessionStorage(store);
      setLoading(false);
      return;
    }
    let cached: User;
    try {
      cached = JSON.parse(saved);
      if (!['citizen', 'admin'].includes(cached.role)) throw new Error('Unknown account role.');
    } catch {
      clearSessionStorage(store);
      setLoading(false);
      return;
    }

    if (!demoMode && store === window.localStorage && cached.role !== 'citizen') {
      writeSessionStorage(token, saved, false);
      store = window.sessionStorage;
    }

    client.get<{ user: User }>('/auth/me', { signal: controller.signal, timeout: 6000 })
      .then(({ data }) => {
        if (controller.signal.aborted || sessionStore().getItem(sessionKeys.token) !== token) return;
        const userJson = JSON.stringify(data.user);
        if (!demoMode && store === window.localStorage && data.user.role !== 'citizen') {
          writeSessionStorage(token, userJson, false);
        } else {
          store.setItem(sessionKeys.user, userJson);
        }
        setUser(data.user);
        setSessionToken(token);
      })
      .catch((error) => {
        if (controller.signal.aborted || sessionStore().getItem(sessionKeys.token) !== token) return;
        if ((!demoMode && cached.role !== 'citizen') || (isAxiosError(error) && [401, 403].includes(error.response?.status || 0))) clearSessionStorage(store);
        else { setUser(cached); setSessionToken(token); }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const persistSession = (token: string, nextUser: User, remember = false) => {
    writeSessionStorage(token, JSON.stringify(nextUser), remember && nextUser.role === 'citizen');
    setSessionToken(token);
    setUser(nextUser);
  };

  const login = async (email: string, password: string, remember = false) => {
    const { data } = await client.post<SignedIn>('/auth/login', { email, password });
    persistSession(data.token, data.user, remember);
    return data.user;
  };
  const register = async (fields: SignUp) => {
    const { data } = await client.post<SignedIn>('/auth/register', fields);
    persistSession(data.token, data.user);
    return data.user;
  };
  const updateUser = (patch: Partial<User>) => {
    if (!patch) return;
    setUser((previous) => {
      if (!previous) return previous;
      const next = { ...previous, ...patch };
      sessionStore().setItem(sessionKeys.user, JSON.stringify(next));
      return next;
    });
  };
  const refreshMe = async () => {
    const { data } = await client.get<{ user: User }>('/auth/me');
    updateUser(data.user);
    return data.user;
  };
  const logout = () => {
    clearSessionStorage();
    setSessionToken(null);
    setUser(null);
  };
  return <AuthContext.Provider value={{ user, sessionToken, loading, login, register, updateUser, refreshMe, logout, persistSession }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
