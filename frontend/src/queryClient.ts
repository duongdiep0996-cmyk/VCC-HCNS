import { QueryClient } from '@tanstack/react-query';

/** Để riêng khỏi App.tsx để sửa code lúc dev không làm mất cache. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Lỗi 4xx (không quyền, không tìm thấy...) thử lại cũng vô ích
      retry: (count, error) => {
        const status = (error as { status?: unknown }).status;
        return !(typeof status === 'number' && status < 500) && count < 2;
      },
    },
  },
});
