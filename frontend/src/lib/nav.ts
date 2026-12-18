import { router } from '@/router';

/** Chuyển trang trong giao diện mới (dùng được ngoài component, ví dụ trong hàm tiện ích của trang). */
export const go = (path: string) => void router.navigate(path);

