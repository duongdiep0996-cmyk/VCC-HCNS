/**
 * Icon của khung (chuyển từ Cam):
 * PanelToggleIcon: nút mở rộng / thu gọn menu (3 vạch + khung, vạch dài ra khi mở).
 */
export function PanelToggleIcon({ open }: { open: boolean }) {
  return (
    <svg className={`vhr-panel-icon${open ? ' open' : ''}`} viewBox="0 0 20 20" width="1em" height="1em" aria-hidden="true">
      <g fill="currentColor">
        <rect className="vhr-panel-icon-bar" x="1.5" y="3.75" width="6.25" height="2.4" rx="1.2" />
        <rect className="vhr-panel-icon-bar" x="1.5" y="8.8" width="6.25" height="2.4" rx="1.2" />
        <rect className="vhr-panel-icon-bar" x="1.5" y="13.85" width="6.25" height="2.4" rx="1.2" />
      </g>
      <rect x="10.4" y="4.15" width="8.1" height="11.7" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
