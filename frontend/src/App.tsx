import { RouterProvider } from 'react-router';
import { App as AntApp, ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import type { Locale } from 'antd/es/locale';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/auth/AuthProvider';
import { TopProgress } from '@/components/TopProgress';
import { queryClient } from '@/queryClient';
import { router } from '@/router';
import { antdTheme } from '@/theme';

/** antd/locale/* là CommonJS: lúc dev Vite nạp thành { default: locale }. */
const viBase = (viVN as Locale & { default?: Locale }).default ?? viVN;
/** Ô nhảy trang ở chân bảng ghi "Đến trang [ ]" như Cam. */
const vi: Locale = { ...viBase, Pagination: { ...viBase.Pagination, jump_to: 'Đến trang', page: '' } };

export function App() {
  return (
    <ConfigProvider locale={vi} theme={antdTheme}>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <TopProgress />
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  );
}
