import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Button, Checkbox, Dropdown, Grid, Input, Pagination, Popover, Select, Skeleton, Spin, Table, type MenuProps, type TableColumnsType, type TableProps } from 'antd';
import { CheckOutlined, CloseOutlined, FilterFilled, MoreOutlined, SearchOutlined, ThunderboltFilled } from '@ant-design/icons';
import type { Paged } from '@/api/types';
import { LogoMark } from '@/components/Logo';
import { TONES, type StateLabel, type Tone } from '@/utils/format';

/*
 * Các phần của trang danh sách chuyển từ Cam (ninja-service/frontend/src/components/list/ListParts.tsx):
 * toolbar phẳng trong đầu trang trắng, lọc nhanh dạng chip, bảng có cột STT + footer phân trang, nhãn trạng thái
 * nền nhạt, thao tác của dòng gom vào nút ⋮. Màu theo bảng màu xanh VCCONS. Dữ liệu phân trang: Paged<T> (rows, total).
 */

/** Icon sắp xếp: hai mũi tên tam giác lên/xuống. */
function SortIcon() {
  return (
    <span className="anticon vhr-sort-icon" aria-hidden="true">
      <svg viewBox="0 0 10 16" width="0.7em" height="1.1em" fill="currentColor">
        <path d="M5 1 9.5 6.5h-9z" />
        <path d="M5 15 .5 9.5h9z" />
      </svg>
    </span>
  );
}

/* ---------------- Toolbar ---------------- */

export interface SortOption {
  value: string;
  label: string;
}

interface ToolbarProps {
  /** Bỏ trống keyword/onKeyword thì không có ô tìm kiếm (API không hỗ trợ tìm). */
  keyword?: string;
  onKeyword?: (value: string) => void;
  placeholder?: string;
  filterCount?: number;
  filter?: ReactNode;
  sort?: string;
  sortOptions?: SortOption[];
  onSort?: (value: string) => void;
  right?: ReactNode;
}

export function Toolbar({
  keyword = '',
  onKeyword,
  placeholder,
  filterCount = 0,
  filter,
  sort,
  sortOptions,
  onSort,
  right,
}: ToolbarProps) {
  const [text, setText] = useState(keyword);
  const [filterOpen, setFilterOpen] = useState(false);

  // Chỉ đồng bộ lại khi giá trị bên ngoài thật sự khác (xoá lọc, đổi URL): tránh cắt mất dấu cách cuối khi đang gõ dở
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (keyword !== text.trim()) setText(keyword); }, [keyword]);
  useEffect(() => {
    if (!onKeyword || text === keyword) return;
    const timer = setTimeout(() => onKeyword(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [text, keyword, onKeyword]);

  const sortLabel = sortOptions?.find((o) => o.value === sort)?.label;
  const hasButtons = filter || (sortOptions && onSort);

  return (
    <div className="vhr-list-toolbar">
      {onKeyword && (
        <Input
          className="vhr-list-search"
          variant="borderless"
          prefix={<SearchOutlined style={{ color: '#9aa6b8' }} />}
          placeholder={placeholder ?? 'Tìm kiếm'}
          value={text}
          allowClear
          onChange={(e) => setText(e.target.value)}
        />
      )}
      {onKeyword && hasButtons && <span className="vhr-list-sep" />}
      {filter && (
        <Popover
          trigger="click"
          placement="bottomLeft"
          open={filterOpen}
          onOpenChange={setFilterOpen}
          title="Bộ lọc"
          content={<div style={{ width: 320, maxWidth: 'calc(100vw - 48px)' }}>{filter}</div>}
        >
          <button type="button" className={`vhr-list-btn${filterCount ? ' on' : ''}`}>
            {filterCount ? `Bộ lọc (${filterCount})` : 'Bộ lọc'} <FilterFilled />
          </button>
        </Popover>
      )}
      {sortOptions && onSort && (
        <Dropdown
          trigger={['click']}
          menu={{
            selectable: true,
            selectedKeys: sort ? [sort] : [],
            items: sortOptions.map((o) => ({
              key: o.value,
              label: o.label,
              icon: o.value === sort ? <CheckOutlined /> : <span style={{ width: 14, display: 'inline-block' }} />,
            })),
            onClick: ({ key }) => onSort(key),
          }}
        >
          <button type="button" className="vhr-list-btn" title={sortLabel}>
            Sắp xếp <SortIcon />
          </button>
        </Dropdown>
      )}
      {right && <div className="vhr-list-toolbar-right">{right}</div>}
    </div>
  );
}

/* ---------------- Lọc nhanh ---------------- */

export interface ChipOption {
  value: string;
  label: string;
  /** Màu chấm trước nhãn. */
  color: string;
}

export interface ChipGroup {
  title: string;
  value?: string;
  options: ChipOption[];
  onChange: (value: string | undefined) => void;
}

export function QuickFilters({ groups, onClear }: { groups: ChipGroup[]; onClear?: () => void }) {
  return (
    <div className="vhr-quick">
      <span className="vhr-quick-label">
        <ThunderboltFilled /> Lọc nhanh
      </span>
      {groups.map((g) => (
        <span className="vhr-chip-group" key={g.title}>
          <span className="vhr-chip-group-title">{g.title}</span>
          {g.options.map((o) => (
            <button
              key={o.value}
              type="button"
              className={`vhr-chip${g.value === o.value ? ' active' : ''}`}
              style={{ '--dot': o.color } as CSSProperties}
              onClick={() => g.onChange(g.value === o.value ? undefined : o.value)}
            >
              {o.label}
            </button>
          ))}
        </span>
      ))}
      {onClear && (
        <button type="button" className="vhr-clear-filter" onClick={onClear}>
          <CloseOutlined /> Xóa lọc
        </button>
      )}
    </div>
  );
}

/** Chip lọc nhanh từ bảng nhãn trạng thái (chấm màu theo tông của nhãn). */
export function stateChips<S extends string>(labels: Record<S, StateLabel>, states: S[]): ChipOption[] {
  return states.map((s) => ({ value: s, label: labels[s].text, color: TONES[labels[s].tone].dot }));
}

/* ---------------- Trạng thái ---------------- */

/** Nhãn trạng thái: thẻ bo góc nền nhạt như Dưa Hấu. */
export function StatusPill({ text, tone, title }: { text: ReactNode; tone: Tone; title?: string }) {
  const t = TONES[tone];
  return (
    <span className="vhr-status" style={{ color: t.color, background: t.bg }} title={title}>
      {text}
    </span>
  );
}

/** Ô người dùng: avatar chữ viết tắt + tên đậm + email nhỏ. */
export function UserCell({ name, email }: { name?: string | null; email?: string | null }) {
  const source = (name || email || '?').trim();
  const words = source.includes('@') ? [source.split('@')[0]] : source.split(/\s+/);
  const initials = words.length === 1 ? words[0].slice(0, 2).toUpperCase() : (words[0][0] + words[words.length - 1][0]).toUpperCase();
  return (
    <div className="vhr-user-cell">
      <span className="vhr-user-avatar">{initials}</span>
      <div style={{ minWidth: 0 }}>
        <div className="vhr-ellipsis" style={{ fontWeight: 600 }}>
          {name || email || '—'}
        </div>
        {name && email && <div className="vhr-ellipsis vhr-muted">{email}</div>}
      </div>
    </div>
  );
}

/** Giá trị trống trong ô bảng. */
export const empty = <span className="vhr-muted">—</span>;

/* ---------------- Menu thao tác của dòng ---------------- */

export function RowActions({ items }: { items: NonNullable<MenuProps['items']> }) {
  const visible = items.filter(Boolean);
  if (!visible.length) return null;
  // Menu nằm trong portal nhưng sự kiện React vẫn nổi lên tới dòng bảng: chặn ở vỏ bọc để chọn mục không kích hoạt onClick của dòng
  return (
    <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
      <Dropdown trigger={['click']} placement="bottomRight" menu={{ items: visible }}>
        <Button type="text" icon={<MoreOutlined />} aria-label="Thao tác" />
      </Dropdown>
    </span>
  );
}

/* ---------------- Bảng có STT + footer phân trang ---------------- */

/** Độ rộng tối thiểu của cột không khai báo width (dùng để tính độ rộng cuộn ngang). */
const FLEX_MIN = 240;
/** Cột hẹp (STT, nút ⋮, số slot...) giữ đúng độ rộng khai báo, không nở theo khung. */
const RIGID_MAX = 96;

/**
 * Chia độ rộng khung cho các cột: tổng độ rộng tối thiểu nhỏ hơn khung thì phần dư chia cho mọi cột không hẹp theo tỉ
 * lệ độ rộng tối thiểu của chúng (cột chính tính FLEX_MIN), như màn Phiên chạy. Trước đây toàn bộ phần dư dồn vào cột
 * chính nên bảng ít cột có một cột rất rộng còn các cột khác bị ép sát. Bảng rộng hơn khung thì giữ độ rộng tối thiểu
 * và cuộn ngang.
 */
function balanceColumns<T>(columns: TableColumnsType<T>, available: number): TableColumnsType<T> {
  const mins = columns.map((c) => (typeof c.width === 'number' ? c.width : FLEX_MIN));
  const rigid = columns.map((c) => typeof c.width === 'number' && c.width <= RIGID_MAX);
  const total = mins.reduce((a, b) => a + b, 0);
  const rigidSum = mins.reduce((sum, w, i) => sum + (rigid[i] ? w : 0), 0);
  const growable = total - rigidSum;
  const factor = available > total && growable > 0 ? (available - rigidSum) / growable : 1;
  const widths = mins.map((w, i) => (rigid[i] ? w : Math.floor(w * factor)));
  // Phần lẻ do làm tròn dồn vào cột co giãn đầu tiên để tổng khớp đúng độ rộng khung
  const used = widths.reduce((a, b) => a + b, 0);
  const first = rigid.findIndex((r) => !r);
  if (factor > 1 && first >= 0 && available > used) widths[first] += available - used;
  return columns.map((c, i) => ({ ...c, width: widths[i] }));
}

/**
 * Đo khung bảng để kích thước không phụ thuộc dữ liệu (như Dưa Hấu): thân bảng luôn cao bằng khung trừ header,
 * ít dòng thì để trống, nhiều dòng thì cuộn trong bảng; luôn chừa chỗ thanh cuộn dọc để độ rộng cột không đổi.
 */
function useTableMetrics(ref: RefObject<HTMLDivElement | null>) {
  const [bodyHeight, setBodyHeight] = useState<number>();
  const [width, setWidth] = useState(0);
  const [scrollbar, setScrollbar] = useState(0);
  useLayoutEffect(() => {
    const wrap = ref.current;
    if (!wrap) return;
    const update = () => {
      const header = wrap.querySelector<HTMLElement>('.ant-table-header, .ant-table-thead');
      const next = Math.max(160, Math.floor(wrap.clientHeight - (header?.offsetHeight ?? 48)));
      setBodyHeight((prev) => (prev === next ? prev : next));
      setWidth((prev) => (prev === wrap.clientWidth ? prev : wrap.clientWidth));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [ref]);
  // Thân bảng chỉ xuất hiện sau khi đã có bodyHeight nên đo lại sau mỗi lần render
  useLayoutEffect(() => {
    const body = ref.current?.querySelector<HTMLElement>('.ant-table-body');
    if (body) {
      const w = body.offsetWidth - body.clientWidth;
      setScrollbar((prev) => (prev === w ? prev : w));
    }
  });
  return { bodyHeight, width, scrollbar };
}

type ColumnTitle<T> = TableColumnsType<T>[number]['title'];

/**
 * Header là bảng riêng, nhận độ rộng cột đo từ thân bảng. Tiêu đề bọc trong span không có độ rộng nội tại
 * (width 0, min-width 100%) để tiêu đề dài không nới cột header lệch khỏi thân bảng; thiếu chỗ thì "…".
 */
function headTitle<T>(title: ColumnTitle<T>): ColumnTitle<T> {
  if (title == null || title === '' || typeof title === 'function') return title;
  return (
    <span className="vhr-th-title" title={typeof title === 'string' ? title : undefined}>
      {title}
    </span>
  );
}

/* ---------------- Khung xương khi đang tải lần đầu (chưa có dữ liệu) ---------------- */

/** Thẻ giả nhấp nháy (điện thoại) thay cho chữ "Chưa có dữ liệu" lúc chưa tải xong. */
function SkeletonCards({ n = 4 }: { n?: number }) {
  return (
    <div className="vhr-cards" aria-busy="true" aria-label="Đang tải dữ liệu">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="vhr-card-row">
          <Skeleton active title={{ width: '55%' }} paragraph={{ rows: 3, width: ['80%', '60%', '70%'] }} />
        </div>
      ))}
    </div>
  );
}

/** Dòng giả nhấp nháy trong bảng (máy tính) lúc chưa tải xong. */
function SkeletonRows({ n = 8 }: { n?: number }) {
  return (
    <div className="vhr-table-skeleton" aria-busy="true" aria-label="Đang tải dữ liệu">
      <Skeleton active title={false} paragraph={{ rows: n, width: '100%' }} />
    </div>
  );
}

/* ---------------- Điện thoại: mỗi dòng là một thẻ ---------------- */

type Col<T> = TableColumnsType<T>[number];
const hasTitle = <T,>(c: Col<T>) => typeof c.title === 'string' && c.title.trim() !== '';
const colKey = <T,>(c: Col<T>, i: number) => String(c.key ?? ('dataIndex' in c ? c.dataIndex : undefined) ?? i);
/** Chữ thuần trong một nút React (bỏ qua component như StatusPill, Checkbox, Input – chữ của chúng nằm trong props). */
function textOf(n: ReactNode): string {
  if (n == null || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number' || typeof n === 'bigint') return String(n);
  if (Array.isArray(n)) return n.map(textOf).join('');
  if (isValidElement(n) && typeof n.type === 'string') return textOf((n.props as { children?: ReactNode }).children);
  return '';
}
/** Có component (nhãn trạng thái, ô nhập, ô chọn...) bên trong: không coi là ô trống dù không có chữ. */
function hasComponent(n: ReactNode): boolean {
  if (Array.isArray(n)) return n.some(hasComponent);
  if (!isValidElement(n)) return false;
  if (typeof n.type !== 'string') return true;
  return hasComponent((n.props as { children?: ReactNode }).children);
}
/** Giá trị dài (> 24 ký tự: địa chỉ, ghi chú, nơi cấp...) chiếm cả hàng; giá trị ngắn xếp 2 cột. */
const isWide = (n: ReactNode) => textOf(n).length > 24;

/** Nội dung một ô đúng như bảng antd vẽ (dataIndex + render). */
function cellNode<T extends object>(col: Col<T>, row: T, index: number): ReactNode {
  const di = 'dataIndex' in col ? col.dataIndex : undefined;
  const path = di == null ? [] : Array.isArray(di) ? di : [di];
  let raw: unknown = path.length ? row : undefined;
  for (const k of path) raw = raw == null ? undefined : (raw as Record<string, unknown>)[String(k)];
  const out: unknown = col.render ? col.render(raw, row, index) : raw;
  // render có thể trả { children, props } (gộp ô): thẻ chỉ lấy phần nội dung
  if (out && typeof out === 'object' && !isValidElement(out) && 'children' in out) return (out as { children: ReactNode }).children;
  return out as ReactNode;
}
/** Ô trống: không có gì, hoặc chỉ có chữ "—" / "-" (không chứa component). Thẻ ẩn ô trống cho gọn. */
const isBlank = (n: ReactNode) =>
  n == null || n === '' || n === false || n === empty || (!hasComponent(n) && ['', '—', '-', '–'].includes(textOf(n).trim()));

/**
 * Bảng trên điện thoại (< 768px): mỗi dòng là một thẻ thay vì bảng cuộn ngang (chỉ thấy 2 cột).
 * Tự dựng từ chính các cột của bảng: cột đầu (+ cột thứ hai nếu cột đầu là mã ngắn) làm tiêu đề, cột không tiêu đề
 * (nút ⋮, ô chọn) ở góc phải, các cột còn lại thành lưới "nhãn / giá trị" 2 cột; ô trống thì ẩn cho gọn.
 */
type RowKey<T> = (keyof T & string) | ((row: T) => string | number);
const keyOf = <T,>(row: T, rowKey: RowKey<T>) => (typeof rowKey === 'function' ? rowKey(row) : (row[rowKey] as string | number));

interface CardSelection {
  selected: (string | number)[];
  onChange: (keys: (string | number)[]) => void;
  hideSelectAll?: boolean;
}

function CardList<T extends object>({
  columns,
  rows,
  rowKey,
  onRowClick,
  start,
  selection,
  rowClassName,
}: {
  columns: TableColumnsType<T>;
  rows: T[];
  rowKey: RowKey<T>;
  onRowClick?: (row: T) => void;
  start: number;
  selection?: CardSelection;
  rowClassName?: (row: T) => string;
}) {
  const titled = columns.filter(hasTitle);
  const controls = columns.filter((c) => !hasTitle(c));
  // Tiêu đề thẻ: cột tên (Họ và tên / Tên...) in đậm, cột mã (Mã NV, Mã...) nhỏ phía trên – ở vị trí nào cũng được.
  // Không có cột tên thì: cột đầu là mã ngắn -> ghép với cột thứ hai; còn lại lấy cột đầu.
  // (\b không dùng được sau chữ có dấu như "ã" nên so khớp khoảng trắng / hết chuỗi)
  const name = titled.find((c) => /^(họ (và )?tên|tên)(\s|$)/i.test(String(c.title)));
  const code = titled.find((c) => c !== name && /^mã(\s|$)/i.test(String(c.title)));
  const first = titled[0];
  const headCols = name
    ? [code ?? null, name]
    : first && typeof first.width === 'number' && first.width <= 130 && titled.length > 1
      ? [first, titled[1]]
      : [null, first];
  const pair = headCols[0] != null;
  const fieldCols = titled.filter((c) => !headCols.includes(c));
  const headerControls = controls.filter((c) => c.title != null && c.title !== '');
  const keys = rows.map((r) => keyOf(r, rowKey));
  const picked = new Set(selection?.selected ?? []);
  const allPicked = keys.length > 0 && keys.every((k) => picked.has(k));
  return (
    <>
      {headerControls.length > 0 && rows.length > 0 && (
        <div className="vhr-cards-head">
          {headerControls.map((c, i) => (
            <span key={colKey(c, i)}>{typeof c.title === 'function' ? null : (c.title as ReactNode)}</span>
          ))}
          <span>Chọn tất cả trên trang</span>
        </div>
      )}
      {selection && !selection.hideSelectAll && rows.length > 0 && (
        <div className="vhr-cards-head">
          <Checkbox
            checked={allPicked}
            indeterminate={!allPicked && keys.some((k) => picked.has(k))}
            onChange={(e) => selection.onChange(e.target.checked ? [...new Set([...picked, ...keys])] : [...picked].filter((k) => !keys.includes(k)))}
          >
            Chọn tất cả
          </Checkbox>
        </div>
      )}
      <div className="vhr-cards">
        {rows.map((row, i) => {
          const key = keyOf(row, rowKey);
          const ctl = controls.map((c, k) => ({ k: colKey(c, k), n: cellNode(c, row, i) })).filter((x) => !isBlank(x.n));
          if (selection) {
            const on = picked.has(key);
            ctl.unshift({
              k: '__pick',
              n: (
                <Checkbox
                  checked={on}
                  aria-label="Chọn"
                  onChange={() => selection.onChange(on ? [...picked].filter((x) => x !== key) : [...picked, key])}
                />
              ),
            });
          }
          const [main, sub] = headCols.map((c) => (c ? cellNode(c, row, i) : null)).slice(pair ? 0 : 1).concat(null);
          return (
            <div
              key={String(key)}
              className={`vhr-card-row${onRowClick ? ' clickable' : ''}${selection && picked.has(key) ? ' picked' : ''} ${rowClassName?.(row) ?? ''}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === 'Enter' && e.target === e.currentTarget && onRowClick(row) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
            >
              <div className="vhr-card-row-head">
                <div className="vhr-card-row-title">
                  {pair ? (
                    <>
                      <span className="vhr-card-row-pre">
                        <span className="vhr-card-row-no">#{start + i}</span> {main}
                      </span>
                      <span className="vhr-card-row-main">{isBlank(sub) ? empty : sub}</span>
                    </>
                  ) : (
                    <>
                      <span className="vhr-card-row-pre">
                        <span className="vhr-card-row-no">#{start + i}</span>
                      </span>
                      <span className="vhr-card-row-main">{isBlank(main) ? empty : main}</span>
                    </>
                  )}
                </div>
                {ctl.length > 0 && (
                  // Thao tác trong thẻ (⋮, ô chọn) không mở chi tiết của dòng
                  <div className="vhr-card-row-ctl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    {ctl.map((x) => (
                      <span key={x.k}>{x.n}</span>
                    ))}
                  </div>
                )}
              </div>
              <dl className="vhr-card-row-fields">
                {fieldCols.map((c, k) => {
                  const n = cellNode(c, row, i);
                  if (isBlank(n)) return null;
                  return (
                    <div key={colKey(c, k)} className={`vhr-card-field${isWide(n) ? ' wide' : ''}`}>
                      <dt>{c.title as string}</dt>
                      <dd>{n}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          );
        })}
      </div>
    </>
  );
}

interface DataTableProps<T> {
  columns: TableColumnsType<T>;
  data?: Paged<T>;
  loading?: boolean;
  /** Trang hiện tại, bắt đầu từ 1. */
  page: number;
  size: number;
  onPageChange: (page: number, size: number) => void;
  onRowClick?: (row: T) => void;
  rowKey?: keyof T & string;
  emptyText?: string;
}

export function DataTable<T extends object>({
  columns,
  data,
  loading,
  page,
  size,
  onPageChange,
  onRowClick,
  rowKey = 'id' as keyof T & string,
  emptyText,
}: DataTableProps<T>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const { bodyHeight, width, scrollbar } = useTableMetrics(wrapRef);
  const screens = Grid.useBreakpoint();
  // Điện thoại nhỏ (< 576px): bỏ cột STT để dành chỗ cho dữ liệu
  const showIndex = screens.sm !== false;
  const phone = screens.md === false;

  const footer = (
    <div className="vhr-table-footer">
      <div className="vhr-table-footer-left">
        <Select
          size="small"
          value={size}
          style={{ width: 80 }}
          onChange={(s) => onPageChange(1, s)}
          options={[10, 20, 50, 100].map((v) => ({ value: v, label: v }))}
          aria-label="Số dòng mỗi trang"
        />
        <span>{phone ? '' : 'trong '}{(data?.total ?? 0).toLocaleString('vi-VN')} bản ghi</span>
      </div>
      <Pagination
        size="small"
        current={page}
        pageSize={size}
        total={data?.total ?? 0}
        showSizeChanger={false}
        showQuickJumper={!phone}
        simple={phone}
        onChange={(p) => {
          onPageChange(p, size);
          // Thẻ trên điện thoại nằm trong trang cuộn: sang trang thì về đầu danh sách
          if (phone) wrapRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }}
      />
    </div>
  );

  if (phone) {
    const rows = data?.rows ?? [];
    return (
      <div className="vhr-table-card is-cards" ref={wrapRef}>
        {loading && !rows.length ? (
          <SkeletonCards />
        ) : (
          <Spin spinning={!!loading}>
            {rows.length ? (
              <CardList columns={columns} rows={rows} rowKey={rowKey} onRowClick={onRowClick} start={(page - 1) * size + 1} />
            ) : (
              <div className="vhr-empty vhr-cards-empty">
                <LogoMark size={44} />
                <span>{emptyText ?? 'Chưa có dữ liệu'}</span>
              </div>
            )}
          </Spin>
        )}
        {footer}
      </div>
    );
  }

  // width của cột là độ rộng tối thiểu; cột không khai báo width (cột chính) tối thiểu FLEX_MIN. tableLayout auto +
  // scroll.x max-content + ô không xuống dòng: chữ dài thì cột nở theo nội dung và bảng cuộn ngang, không cắt "…".
  const indexColumn: TableColumnsType<T>[number] = {
    title: 'STT',
    key: '__index',
    width: 64,
    align: 'center',
    render: (_v, _r, i) => <span className="vhr-muted">{(page - 1) * size + i + 1}</span>,
  };
  const allColumns: TableColumnsType<T> = showIndex ? [indexColumn, ...columns] : columns;
  const sized: TableColumnsType<T> = balanceColumns(allColumns, width - scrollbar).map((c) => ({
    ...c,
    ellipsis: false,
    title: headTitle(c.title),
  }));

  return (
    <div className="vhr-table-card">
      <div
        ref={wrapRef}
        className="vhr-table-wrap"
        style={{ '--vhr-body-h': bodyHeight ? `${bodyHeight}px` : undefined, '--vhr-sb': `${scrollbar}px` } as CSSProperties}
      >
        <Table<T>
          className="vhr-table"
          rowKey={rowKey}
          columns={sized}
          dataSource={data?.rows ?? []}
          // Lần tải đầu: khung xương thay cho vòng quay đè lên chữ "Chưa có dữ liệu"; tải lại: vòng quay trên dữ liệu cũ
          loading={!!loading && !!data?.rows?.length}
          pagination={false}
          tableLayout="auto"
          scroll={{ x: 'max-content', y: bodyHeight }}
          rowClassName={onRowClick ? 'vhr-row-clickable' : undefined}
          onRow={onRowClick ? (row) => ({ onClick: () => onRowClick(row) }) : undefined}
          locale={{
            emptyText: loading ? (
              <SkeletonRows />
            ) : (
              <div className="vhr-empty">
                <LogoMark size={44} />
                <span>{emptyText ?? 'Chưa có dữ liệu'}</span>
              </div>
            ),
          }}
        />
      </div>
      {footer}
    </div>
  );
}

/* ---------------- Bảng nhỏ trong trang (hồ sơ, hộp thoại...): bảng trên máy tính, thẻ trên điện thoại ---------------- */

/**
 * Thay cho <Table> của antd ở các bảng phụ: cùng props, máy tính vẽ bảng như cũ; điện thoại (< 768px) vẽ thẻ như
 * DataTable. Hỗ trợ rowSelection (ô chọn trong thẻ), onRow().onClick (bấm thẻ), pagination (máy chủ: current/total/
 * onChange; hoặc tự chia trang khi chỉ có pageSize/defaultPageSize), locale.emptyText, loading, rowClassName.
 */
export function ResponsiveTable<T extends object>(props: TableProps<T>) {
  const phone = Grid.useBreakpoint().md === false;
  const pg = props.pagination;
  const [localPage, setLocalPage] = useState(1);
  const isLoading = !!(typeof props.loading === 'object' ? props.loading.spinning : props.loading);
  const firstLoad = isLoading && !(props.dataSource ?? []).length;
  if (!phone) {
    // Lần tải đầu: khung xương thay cho vòng quay đè lên chữ trống
    // Một cỡ chung cho mọi bảng phụ (trang, card, hộp thoại) – trang không tự đặt size
    // Mọi bảng cùng một kiểu (.vhr-table: header xanh nhạt 56px, dòng 56px) – trang chỉ thêm lớp riêng nếu cần
    const cls = `vhr-table${props.className ? ' ' + props.className : ''}`;
    if (firstLoad) return <Table<T> size="middle" {...props} className={cls} loading={false} locale={{ ...props.locale, emptyText: <SkeletonRows n={4} /> }} />;
    return <Table<T> size="middle" {...props} className={cls} />;
  }
  if (firstLoad) {
    return (
      <div className={`vhr-rtable ${props.className ?? ''}`}>
        <SkeletonCards n={3} />
      </div>
    );
  }

  const all = (props.dataSource ?? []) as T[];
  const rowKey = (props.rowKey ?? 'key') as RowKey<T>;
  // Phân trang: máy chủ (có total) hoặc tự chia trên dữ liệu đang có
  const serverPaged = pg && pg.total != null && pg.current != null;
  const pageSize = pg ? (pg.pageSize ?? pg.defaultPageSize ?? 10) : all.length || 1;
  const current = serverPaged ? (pg.current as number) : localPage;
  const rows = pg && !serverPaged ? all.slice((current - 1) * pageSize, current * pageSize) : all;
  const total = serverPaged ? (pg.total as number) : all.length;
  const rs = props.rowSelection;
  const selection: CardSelection | undefined = rs
    ? {
        selected: (rs.selectedRowKeys ?? []) as (string | number)[],
        hideSelectAll: rs.hideSelectAll,
        onChange: (keys) => rs.onChange?.(keys, all.filter((r) => keys.includes(keyOf(r, rowKey))), { type: 'multiple' }),
      }
    : undefined;
  const click = props.onRow
    ? (row: T) => {
        const h = props.onRow?.(row, 0)?.onClick;
        h?.({} as never);
      }
    : undefined;
  const rowClass = typeof props.rowClassName === 'function' ? (r: T) => (props.rowClassName as (r: T, i: number, indent: number) => string)(r, 0, 0) : undefined;
  const emptyText = props.locale?.emptyText;

  return (
    <div className={`vhr-rtable ${props.className ?? ''}`}>
      <Spin spinning={isLoading}>
        {rows.length ? (
          <CardList<T>
            columns={(props.columns ?? []) as TableColumnsType<T>}
            rows={rows}
            rowKey={rowKey}
            onRowClick={click}
            start={(current - 1) * pageSize + 1}
            selection={selection}
            rowClassName={rowClass}
          />
        ) : (
          <div className="vhr-rtable-empty">{typeof emptyText === 'function' ? emptyText() : (emptyText ?? 'Chưa có dữ liệu')}</div>
        )}
      </Spin>
      {pg && total > pageSize && (
        <div className="vhr-rtable-pager">
          <Pagination
            simple
            size="small"
            current={current}
            pageSize={pageSize}
            total={total}
            onChange={(p, sz) => (serverPaged ? pg.onChange?.(p, sz) : setLocalPage(p))}
          />
        </div>
      )}
    </div>
  );
}
