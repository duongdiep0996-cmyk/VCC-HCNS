import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Grid, Input, type InputProps } from 'antd';

/*
 * Phần dùng chung của các trang Quản trị hệ thống (chuyển từ public/js/pages/admin.js).
 * Mỗi trang con là một route /admin/:tab, menu trái là điều hướng nên không có thanh tab trong trang.
 */

export type AdminTab = 'users' | 'roles' | 'audit' | 'backup';

/** Cùng bảng quyền với TABS của trang cũ. */
export const ADMIN_TABS: { key: AdminTab; label: string; perm: string }[] = [
  { key: 'users', label: 'Tài khoản', perm: 'user.manage' },
  { key: 'roles', label: 'Vai trò & quyền', perm: 'user.manage' },
  { key: 'audit', label: 'Nhật ký thao tác', perm: 'audit.view' },
  { key: 'backup', label: 'Sao lưu', perm: 'backup.run' },
];

/** Điện thoại (< 768px): nút đầu trang chỉ còn icon, ngăn kéo toàn màn hình. */
export const usePhone = () => Grid.useBreakpoint().md === false;

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e ?? 'Có lỗi xảy ra'));

/* ---------------- Kiểu dữ liệu API /api/admin/* ---------------- */

export interface AdminUser {
  id: number;
  username: string;
  full_name: string;
  role_code: string;
  role_name?: string | null;
  active: number;
  must_change_password: number;
  failed_attempts?: number;
  locked_until?: string | null;
  last_login_at?: string | null;
  created_at?: string | null;
  overrides: { permission: string; allow: number }[];
}

export interface Role {
  code: string;
  name: string;
  permissions: string[];
}

export interface RolesData {
  permissions: Record<string, string>;
  roles: Role[];
}

/** Đang bị tạm khoá do nhập sai mật khẩu (cùng điều kiện với trang cũ / máy chủ). */
export const isLocked = (u: Pick<AdminUser, 'locked_until'>) => !!u.locked_until && u.locked_until > new Date().toISOString();

/* ---------------- Nút chính ở đầu trang ---------------- */

/* ---------------- Ô nhập lọc có trễ ---------------- */

/** Ô nhập trong bộ lọc: báo giá trị sau khi ngừng gõ 350ms (như ô tìm kiếm của Toolbar). */
export function DebouncedInput({
  value = '',
  onChange,
  ...rest
}: { value?: string; onChange: (v: string) => void } & Omit<InputProps, 'value' | 'onChange'>) {
  const [text, setText] = useState(value);
  // Giá trị từ ngoài đổi (xoá lọc, quay lại): cập nhật ô, nhưng giữ dấu cách người dùng đang gõ dở
  useEffect(() => setText((t) => (t.trim() === value ? t : value)), [value]);
  useEffect(() => {
    // So sánh sau khi bỏ khoảng trắng: gõ thừa dấu cách không gửi lại cùng một giá trị mãi
    if (text.trim() === value) return;
    const t = setTimeout(() => onChange(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return <Input {...rest} value={text} allowClear onChange={(e) => setText(e.target.value)} />;
}

/* ---------------- Trạng thái danh sách trên URL ---------------- */

/**
 * Trang, cỡ trang, từ khoá, bộ lọc lưu trên URL (như useListState của Cam) để F5 / quay lại vẫn giữ.
 * Trang bắt đầu từ 1, máy chủ cũng đánh trang từ 1.
 */
export function useListState<F extends string>(defaults: { size?: number }, filterKeys: readonly F[]) {
  const [params, setParams] = useSearchParams();

  const state = useMemo(() => {
    const filters = {} as Record<F, string | undefined>;
    filterKeys.forEach((k) => {
      filters[k] = params.get(k) ?? undefined;
    });
    return {
      page: Math.max(1, Number(params.get('page')) || 1),
      size: Number(params.get('size')) || defaults.size || 20,
      keyword: params.get('q') ?? '',
      filters,
    };
  }, [params, defaults.size, filterKeys]);

  /** Không truyền page = về trang 1. */
  const update = useCallback(
    (patch: Record<string, string | number | undefined>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!('page' in patch)) next.delete('page');
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const clearFilters = useCallback(() => update(Object.fromEntries(filterKeys.map((k) => [k, undefined]))), [update, filterKeys]);

  return {
    ...state,
    activeFilterCount: filterKeys.filter((k) => state.filters[k] !== undefined).length,
    setKeyword: useCallback((q: string) => update({ q }), [update]),
    setPage: (page: number, size: number) => update({ page, size }),
    setFilter: useCallback((key: F, value: string | undefined) => update({ [key]: value }), [update]),
    clearFilters,
  };
}
