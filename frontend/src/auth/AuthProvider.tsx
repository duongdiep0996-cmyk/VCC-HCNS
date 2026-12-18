import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, SESSION_EXPIRED } from '@/api/client';
import type { Me, Meta } from '@/api/types';
import { queryClient } from '@/queryClient';

export interface AuthState {
  /** undefined: đang kiểm tra phiên; null: chưa đăng nhập. */
  me: Me | null | undefined;
  meta: Meta | null;
  can: (perm: string) => boolean;
  canAny: (...perms: string[]) => boolean;
  login: (username: string, password: string) => Promise<{ mustChangePassword: boolean }>;
  logout: () => Promise<void>;
  /** Tải lại thông tin tài khoản + danh mục dùng chung (sau đổi mật khẩu, thêm danh mục...). */
  reload: () => Promise<void>;
  reloadMeta: () => Promise<void>;
  /** Lý do quay về trang đăng nhập (hết phiên). */
  notice: string | null;
}

export const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reloadMeta = useCallback(async () => {
    setMeta(await api.get<Meta>('/api/meta'));
  }, []);

  const reload = useCallback(async () => {
    try {
      const m = await api.get<Me>('/api/auth/me');
      setMe(m);
      // Chưa đổi mật khẩu lần đầu thì API khác trả 403: chỉ tải danh mục khi đã đổi
      if (!m.mustChangePassword) await reloadMeta();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else throw e;
    }
  }, [reloadMeta]);

  useEffect(() => {
    reload().catch(() => setMe(null));
    const onExpired = () => {
      setNotice('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
      setMe(null);
      queryClient.clear();
    };
    window.addEventListener(SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED, onExpired);
  }, [reload]);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api.post<{ ok: boolean; mustChangePassword: boolean }>('/api/auth/login', { username, password });
    setNotice(null);
    await reload();
    return { mustChangePassword: r.mustChangePassword };
  }, [reload]);

  const logout = useCallback(async () => {
    try { await api.post('/api/auth/logout'); } catch { /* vẫn đăng xuất trên giao diện */ }
    queryClient.clear();
    setMeta(null);
    setMe(null);
  }, []);

  const value = useMemo<AuthState>(() => {
    const perms = new Set(me?.permissions ?? []);
    const can = (p: string) => perms.has(p);
    return { me, meta, can, canAny: (...ps) => ps.some(can), login, logout, reload, reloadMeta, notice };
  }, [me, meta, login, logout, reload, reloadMeta, notice]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
