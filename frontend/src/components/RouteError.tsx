import { useEffect } from 'react';
import { useRouteError } from 'react-router';
import { Button, Result } from 'antd';

const RELOAD_KEY = 'vhr.chunkReload';

/** Lỗi do bản build mới đã thay file trang (tên file có mã băm) trong lúc tab cũ còn mở. */
const isChunkError = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|error loading dynamically/i.test(String((e as Error)?.message ?? e));

/**
 * Màn hình lỗi của router thay cho trang lỗi mặc định (tiếng Anh) của React Router.
 * Gặp lỗi tải file trang sau khi cập nhật phiên bản thì tự tải lại trang một lần.
 */
export function RouteError() {
  const error = useRouteError();
  const chunk = isChunkError(error);

  useEffect(() => {
    if (!chunk) return;
    try {
      if (sessionStorage.getItem(RELOAD_KEY)) return;
      sessionStorage.setItem(RELOAD_KEY, '1');
    } catch {
      return;
    }
    window.location.reload();
  }, [chunk]);

  useEffect(() => {
    // Tải được trang thì xoá cờ để lần cập nhật sau vẫn tự tải lại
    const t = setTimeout(() => {
      try {
        sessionStorage.removeItem(RELOAD_KEY);
      } catch {
        /* bỏ qua */
      }
    }, 10000);
    return () => clearTimeout(t);
  }, []);

  console.error(error);
  return (
    <Result
      status={chunk ? 'info' : 'error'}
      title={chunk ? 'Phần mềm vừa được cập nhật' : 'Có lỗi khi hiển thị trang'}
      subTitle={chunk ? 'Vui lòng tải lại trang để dùng phiên bản mới.' : String((error as Error)?.message ?? error)}
      extra={
        <Button type="primary" onClick={() => window.location.reload()}>
          Tải lại trang
        </Button>
      }
    />
  );
}
