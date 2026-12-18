import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Card, Segmented } from 'antd';
import { BarChartOutlined, TableOutlined } from '@ant-design/icons';

/*
 * Biểu đồ SVG tự vẽ (không thư viện ngoài, chạy offline), theo quy tắc trong docs/05-GIAO-DIEN.md:
 * - Màu theo vai trò: phân loại dùng SERIES theo thứ tự cố định (đã kiểm tra mù màu bằng validate_palette, nền trắng);
 *   "Chưa rõ / Khác" dùng OTHER; trạng thái tốt/xấu dùng STATUS kèm nhãn chữ.
 * - Chữ luôn dùng màu chữ (không tô màu theo series); số liệu luôn đọc được không cần rê chuột (chú giải có số, nút "Bảng").
 * - Rê chuột / focus bàn phím vào cột, lát bánh hiện chú thích nổi.
 */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'] as const;
export const OTHER = '#a6b0c0';
export const STATUS = { good: '#0ca30c', warning: '#fab219', critical: '#d03b3b', none: OTHER } as const;

const nf = (v: number) => v.toLocaleString('vi-VN');
const pct = (v: number, total: number) => (total ? `${((v / total) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '0%');

/* ---------------- Chú thích nổi ---------------- */

interface TipRow { name: string; value: string; color?: string }
interface TipState { x: number; y: number; title?: string; rows: TipRow[] }

function useTip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = (e: { clientX: number; clientY: number } | Element, title: string | undefined, rows: TipRow[]) => {
    if (e instanceof Element) {
      const r = e.getBoundingClientRect();
      setTip({ x: r.left + r.width / 2, y: r.top, title, rows });
    } else setTip({ x: e.clientX, y: e.clientY, title, rows });
  };
  const hide = () => setTip(null);
  const node = tip
    ? createPortal(
        <div
          className="vhr-tip"
          role="tooltip"
          style={{
            left: Math.min(tip.x + 14, window.innerWidth - 200),
            top: Math.max(8, tip.y - 12 - 24 * (tip.rows.length + (tip.title ? 1 : 0))),
          }}
        >
          {tip.title && <div className="vhr-tip-title">{tip.title}</div>}
          {tip.rows.map(r => (
            <div className="vhr-tip-row" key={r.name}>
              {r.color && <span className="vhr-tip-key" style={{ background: r.color }} />}
              <b>{r.value}</b>
              <span>{r.name}</span>
            </div>
          ))}
        </div>,
        document.body,
      )
    : null;
  return { show, hide, node };
}

/* ---------------- Thẻ biểu đồ (có nút xem dạng bảng) ---------------- */

export function ChartCard({
  title,
  subtitle,
  table,
  extra,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Bảng số liệu tương đương (bấm "Bảng" để xem, không cần rê chuột). */
  table?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  return (
    <Card
      className="vhr-chart-card"
      title={
        <span className="vhr-chart-title">
          <span>{title}</span>
          {subtitle && <small>{subtitle}</small>}
        </span>
      }
      extra={
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          {extra}
          {table && (
            <Segmented
              size="small"
              value={mode}
              onChange={v => setMode(v as 'chart' | 'table')}
              options={[
                { value: 'chart', icon: <BarChartOutlined />, title: 'Biểu đồ' },
                { value: 'table', icon: <TableOutlined />, title: 'Xem dạng bảng' },
              ]}
            />
          )}
        </span>
      }
    >
      {mode === 'table' && table ? <div style={{ overflowX: 'auto' }}>{table}</div> : children}
    </Card>
  );
}

/** Bảng số liệu đơn giản cho chế độ "Bảng". */
export function DataTableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="vhr-chart-table">
      <thead>
        <tr>{head.map((h, i) => <th key={h} className={i ? 'num' : undefined}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'num' : undefined}>{typeof c === 'number' ? nf(c) : c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------------- Biểu đồ vành khuyên (bánh) ---------------- */

export interface Slice { label: string; value: number; color: string }

function arcPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0} A${r1},${r1} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 ${large} 0 ${x3},${y3} Z`;
}

/**
 * Một tổng chia thành ít phần (≤ 5): vành khuyên + danh sách tên / số / % bên cạnh (số liệu luôn hiện, không chỉ dựa vào màu).
 * Lát bánh cách nhau 2px màu nền; phần bằng 0 không vẽ.
 */
export function Donut({ data, centerLabel = 'Tổng' }: { data: Slice[]; centerLabel?: string }) {
  const [on, setOn] = useState<number | null>(null);
  const { show, hide, node } = useTip();
  const total = data.reduce((a, d) => a + d.value, 0);
  const size = 168, c = size / 2, r1 = 78, r0 = 54;
  let a = 0;
  const parts = total
    ? data.map((d, i) => {
        const a0 = a, a1 = a + (d.value / total) * Math.PI * 2;
        a = a1;
        return { ...d, i, a0, a1 };
      }).filter(p => p.value > 0)
    : [];
  const tip = (p: Slice) => [{ name: p.label, value: `${nf(p.value)} (${pct(p.value, total)})`, color: p.color }];
  return (
    <div className="vhr-donut-wrap">
      <div className="vhr-chart">
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${centerLabel}: ${nf(total)}. ` + data.map(d => `${d.label} ${nf(d.value)}`).join(', ')}>
          {!parts.length && <circle cx={c} cy={c} r={(r0 + r1) / 2} fill="none" stroke="#eef2f8" strokeWidth={r1 - r0} />}
          {parts.length === 1 ? (
            <circle
              cx={c} cy={c} r={(r0 + r1) / 2} fill="none" stroke={parts[0].color} strokeWidth={r1 - r0}
              className="vhr-mark" tabIndex={0}
              onMouseMove={e => show(e, undefined, tip(parts[0]))} onMouseLeave={hide}
            />
          ) : (
            parts.map(p => (
              <path
                key={p.label}
                d={arcPath(c, c, r0, on === p.i ? r1 + 3 : r1, p.a0, p.a1)}
                fill={p.color}
                stroke="#fff"
                strokeWidth={2}
                strokeLinejoin="round"
                className="vhr-mark"
                tabIndex={0}
                aria-label={`${p.label}: ${nf(p.value)} (${pct(p.value, total)})`}
                onMouseEnter={() => setOn(p.i)}
                onMouseMove={e => show(e, undefined, tip(p))}
                onMouseLeave={() => { setOn(null); hide(); }}
                onFocus={e => { setOn(p.i); show(e.currentTarget, undefined, tip(p)); }}
                onBlur={() => { setOn(null); hide(); }}
              />
            ))
          )}
          <text x={c} y={c + 4} textAnchor="middle" className="vhr-donut-center-value">{nf(total)}</text>
          <text x={c} y={c + 22} textAnchor="middle" className="vhr-donut-center-label">{centerLabel}</text>
        </svg>
      </div>
      <ul className="vhr-donut-list">
        {data.map((d, i) => (
          <li key={d.label} className={on === i ? 'on' : undefined} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)}>
            <span className="vhr-swatch" style={{ background: d.color }} />
            <span className="name" title={d.label}>{d.label}</span>
            <span className="val">{nf(d.value)}</span>
            <span className="pct">{pct(d.value, total)}</span>
          </li>
        ))}
      </ul>
      {node}
    </div>
  );
}

/* ---------------- Thanh ngang (so sánh / xếp hạng) ---------------- */

export interface BarItem { label: string; value: number; title?: string; other?: boolean; href?: string }

/** Một màu cho mọi thanh (một chuỗi số liệu); số ở đầu thanh. Giữ thứ tự truyền vào (xếp hạng hoặc thứ tự tự nhiên). */
export function BarList({ data, color = SERIES[0], empty = 'Chưa có dữ liệu' }: { data: BarItem[]; color?: string; empty?: string }) {
  const max = Math.max(1, ...data.map(d => d.value));
  if (!data.length) return <div className="vhr-empty"><span>{empty}</span></div>;
  return (
    <ul className="vhr-barlist">
      {data.map(d => {
        const inner = (
          <>
            <span className="name" title={d.title || d.label}>{d.label}</span>
            <span className="track" aria-hidden="true">
              <span className="fill" style={{ width: `${(d.value / max) * 100}%`, background: d.other ? undefined : color }} />
            </span>
            <span className="val">{nf(d.value)}</span>
          </>
        );
        return (
          <li key={d.label} className={d.other ? 'other' : undefined} title={`${d.title || d.label}: ${nf(d.value)}`}>
            {d.href ? <a href={d.href} style={{ display: 'contents' }}>{inner}</a> : inner}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------- Cột nhóm theo thời gian ---------------- */

export interface ColumnSeries { name: string; color: string; values: number[] }

function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/**
 * Cột nhóm (≤ 24px mỗi cột, đầu bo 4px, chân vuông trên đường gốc, các cột cạnh nhau cách 2px).
 * Rê chuột vào một tháng: một chú thích liệt kê mọi chuỗi của tháng đó.
 */
export function ColumnChart({ categories, series, height = 240 }: { categories: string[]; series: ColumnSeries[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const { show, hide, node } = useTip();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(280, Math.round(el.clientWidth)));
    return () => ro.disconnect();
  }, []);
  const padL = 34, padR = 8, padT = 10, padB = 26;
  const plotW = w - padL - padR, plotH = height - padT - padB;
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => Math.round(max * t)).filter((v, i, arr) => arr.indexOf(v) === i);
  const band = plotW / categories.length;
  const gap = 2;
  const barW = Math.max(4, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / series.length));
  const groupW = barW * series.length + gap * (series.length - 1);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const labelEvery = band < 34 ? 2 : 1;
  const col = (x: number, v: number) => {
    const top = y(v), base = padT + plotH, r = Math.min(4, barW / 2, base - top);
    if (v <= 0) return '';
    return `M${x},${base} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + barW - r},${top} Q${x + barW},${top} ${x + barW},${top + r} L${x + barW},${base} Z`;
  };
  const rows = (i: number) => series.map(s => ({ name: s.name, value: nf(s.values[i] ?? 0), color: s.color }));
  return (
    <div ref={ref} className="vhr-chart">
      <svg viewBox={`0 0 ${w} ${height}`} height={height} role="img" aria-label={series.map(s => `${s.name}: ${s.values.map((v, i) => `${categories[i]} ${v}`).join(', ')}`).join('. ')}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} className={t === 0 ? 'vhr-baseline' : 'vhr-grid-line'} />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="vhr-axis-text">{nf(t)}</text>
          </g>
        ))}
        {categories.map((c, i) => {
          const x0 = padL + band * i + (band - groupW) / 2;
          return (
            <g key={c}>
              {hover === i && <rect x={padL + band * i} y={padT} width={band} height={plotH} fill="#f3f7fd" />}
              {series.map((s, k) => (
                <path key={s.name} d={col(x0 + k * (barW + gap), s.values[i] ?? 0)} fill={s.color} className="vhr-mark" />
              ))}
              {i % labelEvery === (categories.length - 1) % labelEvery && (
                <text x={padL + band * i + band / 2} y={height - 8} textAnchor="middle" className="vhr-axis-text">{c}</text>
              )}
              <rect
                className="vhr-hit"
                x={padL + band * i} y={padT} width={band} height={plotH}
                tabIndex={0}
                aria-label={`${c}: ` + rows(i).map(r => `${r.name} ${r.value}`).join(', ')}
                onMouseEnter={() => setHover(i)}
                onMouseMove={e => show(e, c, rows(i))}
                onMouseLeave={() => { setHover(null); hide(); }}
                onFocus={e => { setHover(i); show(e.currentTarget, c, rows(i)); }}
                onBlur={() => { setHover(null); hide(); }}
              />
            </g>
          );
        })}
      </svg>
      <div className="vhr-legend">
        {series.map(s => (
          <span className="vhr-legend-item" key={s.name}><span className="vhr-swatch" style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
      {node}
    </div>
  );
}

/* ---------------- Đường xu hướng nhỏ trong ô số liệu ---------------- */

/** 12 điểm, màu nhạt; điểm cuối (tháng hiện tại) màu nhấn. */
export function Sparkline({ values, width = 96, height = 28, color = SERIES[0] }: { values: number[]; width?: number; height?: number; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values), step = (width - 6) / (values.length - 1);
  const pts = values.map((v, i) => [3 + i * step, height - 3 - (v / max) * (height - 6)] as const);
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
      <polyline points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke="#c3cbd8" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={4} fill={color} stroke="#fff" strokeWidth={2} />
    </svg>
  );
}
