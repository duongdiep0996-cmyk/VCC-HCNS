import dayjs from 'dayjs';

/** Chữ viết tắt cho avatar: "Quản trị hệ thống" → "QT". */
export function initials(name?: string | null, fallback?: string | null) {
  const source = (name || fallback || '?').trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return (words[0] || '?').slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** yyyy-mm-dd → dd/mm/yyyy (giữ nguyên nếu không đúng dạng). */
export function fmtDate(v?: string | null): string {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
}
export function fmtDateTime(v?: string | null): string {
  if (!v) return '';
  const d = dayjs(String(v).includes('T') ? v : String(v).replace(' ', 'T'));
  return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : String(v);
}
/** yyyy-mm → mm/yyyy */
export function fmtMonth(v?: string | null): string {
  const m = String(v || '').match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}/${m[1]}` : '';
}
export const fmtMoney = (v?: number | string | null) => (v == null || v === '' ? '' : Number(v).toLocaleString('vi-VN'));
export const fmtNum = (v?: number | null) => (v ?? 0).toLocaleString('vi-VN');

/** Tông màu của nhãn trạng thái (thẻ nền nhạt như Cam) và chấm màu ở Lọc nhanh. */
export type Tone = 'green' | 'orange' | 'red' | 'grey' | 'blue';

export const TONES: Record<Tone, { color: string; bg: string; dot: string }> = {
  green: { color: '#1e7b3c', bg: '#e6f6e3', dot: '#2f9e44' },
  orange: { color: '#b45309', bg: '#fff1d6', dot: '#fd7e14' },
  red: { color: '#c92a2a', bg: '#ffe3e3', dot: '#e03131' },
  grey: { color: '#5b6170', bg: '#f0f1f4', dot: '#9aa0ad' },
  blue: { color: '#1c5fb8', bg: '#e7f0ff', dot: '#3b82f6' },
};

export interface StateLabel {
  text: string;
  /** Màu Tag của antd. */
  color: string;
  tone: Tone;
}

/** Tuỳ chọn cho <Select> từ danh mục. */
export const opt = <T extends { id: number; code: string }>(list: T[] = [], label: (x: T) => string = x => x.code) =>
  list.map(x => ({ value: x.id, label: label(x) }));
