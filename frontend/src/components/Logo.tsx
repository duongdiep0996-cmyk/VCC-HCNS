/** Biểu tượng VCCONS HCNS (thẻ hồ sơ trên nền xanh, vạch vàng) – vẽ lại từ public/img/icon.svg. */
export function LogoMark({ size = 32, muted }: { size?: number; muted?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={muted ? { opacity: 0.55, filter: 'grayscale(0.3)' } : undefined}>
      <rect width="64" height="64" rx="14" fill="#1f4f8f" />
      <rect x="12" y="18" width="40" height="28" rx="4" fill="#fff" />
      <circle cx="24" cy="30" r="5" fill="#1f4f8f" />
      <rect x="19" y="37" width="10" height="4" rx="2" fill="#1f4f8f" />
      <rect x="33" y="26" width="14" height="3" rx="1.5" fill="#f2a900" />
      <rect x="33" y="32" width="12" height="3" rx="1.5" fill="#9fb3cf" />
      <rect x="33" y="38" width="9" height="3" rx="1.5" fill="#9fb3cf" />
    </svg>
  );
}

/** Logo chữ: "VCCONS HCNS" (chữ HCNS màu nhấn). */
export function Logo({ size = 30, iconOnly }: { size?: number; iconOnly?: boolean }) {
  return (
    <span className="vhr-logo">
      <LogoMark size={size} />
      {!iconOnly && (
        <span>
          VCCONS <span className="vhr-logo-accent">HCNS</span>
        </span>
      )}
    </span>
  );
}
