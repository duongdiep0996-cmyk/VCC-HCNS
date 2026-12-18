import { useEffect, useState, useSyncExternalStore } from 'react';
import { inflightStore } from '@/api/client';

/**
 * Thanh tiến trình mảnh (vàng) ở mép trên màn hình khi đang chờ máy chủ: tải danh sách, lưu, lọc, xuất...
 * Chỉ hiện nếu chờ quá 250ms (thao tác nhanh không bị nháy); qua mạng điện thoại chậm thì người dùng biết là đang chạy.
 */
export function TopProgress() {
  const busy = useSyncExternalStore(inflightStore.subscribe, inflightStore.get) > 0;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), 250);
    return () => clearTimeout(t);
  }, [busy]);
  return <div className={`vhr-topbar${show ? ' on' : ''}`} role="progressbar" aria-label="Đang tải dữ liệu" aria-hidden={!show} />;
}
