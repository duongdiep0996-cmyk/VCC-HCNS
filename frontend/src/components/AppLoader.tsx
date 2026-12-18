import { LogoMark } from './Logo';

/** Màn hình chờ (kiểm tra phiên, tải trang): logo nhịp nhẹ + dòng chữ. */
export function AppLoader({ label = 'Đang tải', fullscreen = true }: { label?: string; fullscreen?: boolean }) {
  return (
    <div className={fullscreen ? 'vhr-loader-screen' : 'vhr-loader-inline'} role="status" aria-live="polite">
      <div className="vhr-loader">
        <span className="vhr-loader-mark"><LogoMark size={52} /></span>
        <span className="vhr-loader-bar" aria-hidden="true" />
        <span className="vhr-loader-label">{label}…</span>
      </div>
    </div>
  );
}
