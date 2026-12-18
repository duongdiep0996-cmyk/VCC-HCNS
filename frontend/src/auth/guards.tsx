import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Result } from 'antd';
import { useAuth } from './useAuth';
import { AppLoader } from '@/components/AppLoader';
import { ChangePasswordGate } from '@/components/ChangePasswordGate';

/** Chưa đăng nhập -> trang đăng nhập; chưa đổi mật khẩu lần đầu -> bắt buộc đổi trước khi dùng. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, meta } = useAuth();
  const location = useLocation();
  if (me === undefined) return <AppLoader />;
  if (me === null) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (me.mustChangePassword) return <ChangePasswordGate />;
  if (!meta) return <AppLoader />;
  return <>{children}</>;
}

/** Trang cần ít nhất một trong các quyền. */
export function RequirePerm({ any, children }: { any: string[]; children: ReactNode }) {
  const { canAny } = useAuth();
  if (any.length && !canAny(...any)) {
    return <Result status="403" title="Không có quyền" subTitle="Tài khoản của bạn chưa được cấp quyền xem trang này." />;
  }
  return <>{children}</>;
}
