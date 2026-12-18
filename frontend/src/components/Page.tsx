import type { ReactNode } from 'react';
import { Button, Dropdown, Grid, Tooltip } from 'antd';
import { MoreOutlined } from '@ant-design/icons';

/** Màn cảm ứng (không rê chuột được): tooltip bị "dính" sau khi chạm nên không dùng tooltip. */
export const canHover = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(hover: hover)').matches;

/**
 * Nút phụ ở đầu trang: compact (điện thoại) thì chỉ còn icon kèm tooltip, để nhiều nút không đẩy đầu trang thành
 * nhiều hàng chen nhau.
 */
export function HeadButton({
  icon,
  label,
  compact,
  loading,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  compact?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  if (!compact) {
    return (
      <Button icon={icon} loading={loading} onClick={onClick}>
        {label}
      </Button>
    );
  }
  const btn = <Button icon={icon} loading={loading} onClick={onClick} aria-label={label} title={canHover() ? undefined : label} />;
  return canHover() ? <Tooltip title={label}>{btn}</Tooltip> : btn;
}

export interface HeadAction {
  key: string;
  icon: ReactNode;
  label: string;
  /** Nhãn ngắn cho nút trên điện thoại (mặc định = label). */
  short?: string;
  onClick: () => void;
  primary?: boolean;
  danger?: boolean;
  /** Đang chạy (lưu, sao lưu, tải lại...): nút hiện vòng quay và không bấm lại được. */
  loading?: boolean;
}

/**
 * Nhóm nút thao tác ở đầu trang:
 * - Máy tính: đủ nút có chữ; compact (màn vừa): nút phụ chỉ còn icon + tooltip, nút chính vẫn có chữ.
 * - Điện thoại: nút chính có chữ (nhãn ngắn) + một nút "Thao tác" mở danh sách các việc còn lại có chữ đầy đủ –
 *   thay cho hàng icon không chữ khó đoán. Chỉ có một việc phụ thì hiện luôn nút có chữ.
 */
export function HeadActions({ items, compact }: { items: (HeadAction | false | null | undefined)[]; compact?: boolean }) {
  const phone = Grid.useBreakpoint().md === false;
  const list = items.filter(Boolean) as HeadAction[];
  if (!list.length) return null;
  if (!phone) {
    return (
      <>
        {list.map((a) =>
          a.primary || !compact ? (
            <Button key={a.key} type={a.primary ? 'primary' : 'default'} danger={a.danger} icon={a.icon} loading={a.loading} onClick={a.onClick}>
              {a.label}
            </Button>
          ) : (
            <HeadButton key={a.key} icon={a.icon} label={a.label} compact loading={a.loading} onClick={a.onClick} />
          ),
        )}
      </>
    );
  }
  const primary = list.filter((a) => a.primary);
  const rest = list.filter((a) => !a.primary);
  return (
    <>
      {rest.length === 1 && (
        <Button icon={rest[0].icon} danger={rest[0].danger} loading={rest[0].loading} onClick={rest[0].onClick}>
          {rest[0].short ?? rest[0].label}
        </Button>
      )}
      {rest.length > 1 && (
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{ items: rest.map((a) => ({ key: a.key, icon: a.icon, label: a.label, danger: a.danger, disabled: a.loading, onClick: a.onClick })) }}
        >
          <Button icon={<MoreOutlined />}>Thao tác</Button>
        </Dropdown>
      )}
      {primary.map((a) => (
        <Button key={a.key} type="primary" danger={a.danger} icon={a.icon} loading={a.loading} onClick={a.onClick}>
          {a.short ?? a.label}
        </Button>
      ))}
    </>
  );
}

/**
 * Khung một trang (như Cam): đầu trang trắng [tiêu đề | mô tả ngắn | nút thao tác bên phải],
 * bên dưới là thân trang có lề.
 * - toolbar: thanh tìm kiếm / bộ lọc / lọc nhanh của trang danh sách, nằm trong đầu trang trắng (như PageHead).
 * - fill: thân trang chiếm hết chiều cao còn lại để khung bảng không co giãn theo số dòng.
 */
export function Page({
  title,
  subtitle,
  actions,
  toolbar,
  fill,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  fill?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      <div className={`vhr-page-head${toolbar ? ' has-toolbar' : ''}`}>
        <div className="vhr-page-title-row">
          <h1 className="vhr-page-title">{title}</h1>
          {subtitle && (
            <span className="vhr-page-sub" title={typeof subtitle === 'string' ? subtitle : undefined}>
              {subtitle}
            </span>
          )}
          {actions && <span className="vhr-page-actions">{actions}</span>}
        </div>
        {toolbar}
      </div>
      <div className={`vhr-page-body${fill ? ' fill' : ''}`}>{children}</div>
    </>
  );
}
