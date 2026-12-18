import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Form, Input, InputNumber, Modal, Select, type InputNumberProps, type SelectProps } from 'antd';
import { ApiError, api } from '@/api/client';
import './expense.css';
import { StatusPill } from '@/components/list/ListParts';
import type { Tone } from '@/utils/format';

/*
 * Phần dùng chung của phân hệ CHI PHÍ HÀNH CHÍNH (server/routes/expense.js): danh mục (meta), nhãn trạng thái,
 * ô nhập tiền (số nguyên đồng, dấu chấm phân cách hàng nghìn), hộp nhập lý do, tham số danh sách trên URL.
 */

export interface ExpCompany { id: number; code: string; name: string; short_name?: string | null; active: number }
export interface ExpGroup { id: number; code: string; name: string; sort: number; active: number }
export interface ExpCategory { id: number; code: string; name: string; group_id: number | null; unit?: string | null; is_reserve: number; active: number }
export interface ExpDepartment { id: number; code: string; name: string; company_id: number | null; is_common: number; active: number }
export interface ExpStaff { id: number; code: string; full_name: string; company_id: number | null; department_id: number | null; title?: string | null; status: string }
export interface ExpFund { id: number; code: string; name: string; company_id: number | null; active: number; opening_date: string; balance: number }
export interface ExpPeriod { id: number; code: string; name: string; year: number; month: number; seq: number; start_date: string; end_date: string; status: string }
export interface ExpenseMeta {
  companies: ExpCompany[];
  groups: ExpGroup[];
  categories: ExpCategory[];
  departments: ExpDepartment[];
  staff: ExpStaff[];
  funds: ExpFund[];
  periods: ExpPeriod[];
  advStatus: Record<string, string>;
  stlStatus: Record<string, string>;
  payMethods: Record<string, string>;
  periodStatus: Record<string, string>;
  staffStatus: Record<string, string>;
  fundKinds: Record<string, { name: string; dir: number; manual: boolean; reason: boolean }>;
  commonRule: string;
  today: string;
}

export function useExpenseMeta() {
  const q = useQuery({ queryKey: ['expense-meta'], queryFn: () => api.get<ExpenseMeta>('/api/expense/meta'), staleTime: 30_000 });
  return { meta: q.data, loading: q.isPending, error: q.error };
}
/** Sau khi lưu danh mục / phiếu: tải lại meta (số dư quỹ, kỳ...) và danh sách liên quan. */
export function useExpenseRefresh() {
  const qc = useQueryClient();
  return useCallback((...keys: string[]) => {
    void qc.invalidateQueries({ queryKey: ['expense-meta'] });
    for (const k of keys) void qc.invalidateQueries({ queryKey: [k] });
  }, [qc]);
}

/* ---------------- Nhãn trạng thái ---------------- */
const ADV_TONE: Record<string, Tone> = { draft: 'grey', pending: 'orange', approved: 'blue', paid: 'blue', settling: 'orange', settled: 'green', cancelled: 'red' };
const STL_TONE: Record<string, Tone> = { draft: 'grey', pending: 'orange', approved: 'green', cancelled: 'red' };
const PERIOD_TONE: Record<string, Tone> = { open: 'blue', pending: 'orange', approved: 'green', locked: 'grey' };
export const ADV_STATUS: Record<string, string> = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', paid: 'Đã thanh toán', settling: 'Đang hoàn ứng', settled: 'Đã hoàn ứng', cancelled: 'Đã huỷ' };
export const STL_STATUS: Record<string, string> = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', cancelled: 'Đã huỷ' };
export const PERIOD_STATUS: Record<string, string> = { open: 'Đang lập', pending: 'Chờ duyệt', approved: 'Đã duyệt', locked: 'Đã khoá' };
export const PAY_METHODS: Record<string, string> = { advance: 'Từ tiền tạm ứng', fund: 'Quỹ chi trực tiếp', bank: 'Chuyển khoản / nguồn khác', personal: 'Người thanh toán tự chi' };
export const RECON_STATE: Record<string, { text: string; tone: Tone }> = {
  balanced: { text: 'Đã cân đối', tone: 'green' },
  surplus: { text: 'Còn thừa', tone: 'blue' },
  needs_transfer: { text: 'Cần cân đối', tone: 'orange' },
  uncovered: { text: 'Vượt chưa bù', tone: 'red' },
};
export const AdvStatus = ({ s }: { s: string }) => <StatusPill text={ADV_STATUS[s] ?? s} tone={ADV_TONE[s] ?? 'grey'} />;
export const StlStatus = ({ s }: { s: string }) => <StatusPill text={STL_STATUS[s] ?? s} tone={STL_TONE[s] ?? 'grey'} />;
export const PeriodStatus = ({ s }: { s: string }) => <StatusPill text={PERIOD_STATUS[s] ?? s} tone={PERIOD_TONE[s] ?? 'grey'} />;
export const ReconState = ({ s }: { s: string }) => <StatusPill text={RECON_STATE[s]?.text ?? s} tone={RECON_STATE[s]?.tone ?? 'grey'} />;

/* ---------------- Tiền ---------------- */
/** 1234567 → "1.234.567"; số âm giữ dấu −. */
export const money = (v?: number | null) => (v == null ? '' : `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('vi-VN')}`);
/** Chênh lệch có dấu: +500.000 / −200.000 / 0. */
export const signed = (v?: number | null) => (!v ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('vi-VN')}`);
export const MoneyText = ({ v, sign, strong }: { v?: number | null; sign?: boolean; strong?: boolean }) => {
  const cls = sign && v ? (v > 0 ? 'exp-neg' : 'exp-pos') : '';
  const t = sign ? signed(v) : money(v ?? 0);
  return <span className={`exp-money ${cls}`}>{strong ? <strong>{t}</strong> : t}</span>;
};

/** Ô nhập tiền: chỉ số nguyên, dấu chấm phân cách hàng nghìn khi gõ. */
export function MoneyInput(props: InputNumberProps<number>) {
  return (
    <InputNumber<number>
      min={0}
      precision={0}
      step={1000}
      style={{ width: '100%' }}
      formatter={(v) => (v === undefined || v === null || `${v}` === '' ? '' : `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.'))}
      parser={(v) => Number(String(v ?? '').replace(/[^\d]/g, '')) || 0}
      inputMode="numeric"
      {...props}
    />
  );
}

/* ---------------- Ô chọn danh mục ---------------- */
const filterOpt: SelectProps['filterOption'] = (input, o) => String(o?.label ?? '').toLowerCase().includes(input.toLowerCase());
export const selectProps = { showSearch: { filterOption: filterOpt }, allowClear: true } as const;
export const periodOptions = (m?: ExpenseMeta, only?: (p: ExpPeriod) => boolean) =>
  (m?.periods ?? []).filter((p) => !only || only(p)).map((p) => ({ value: p.id, label: `${p.name}${p.status === 'locked' ? ' (đã khoá)' : p.status === 'approved' ? ' (đã duyệt)' : ''}` }));
export const companyOptions = (m?: ExpenseMeta) => (m?.companies ?? []).filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.code} – ${c.short_name || c.name}` }));
export const staffOptions = (m?: ExpenseMeta, all = false) =>
  (m?.staff ?? []).filter((s) => all || s.status === 'working').map((s) => ({ value: s.id, label: `${s.code} – ${s.full_name}` }));
export const categoryOptions = (m?: ExpenseMeta, keep: number[] = []) =>
  (m?.categories ?? []).filter((c) => c.active || keep.includes(c.id)).map((c) => ({ value: c.id, label: `${c.code} – ${c.name}${c.is_reserve ? ' (dự phòng)' : ''}${c.active ? '' : ' (ngừng)'}` }));
export const departmentOptions = (m?: ExpenseMeta, keep: number[] = []) =>
  (m?.departments ?? []).filter((d) => d.active || keep.includes(d.id)).map((d) => ({ value: d.id, label: `${d.code} – ${d.name}` }));
export const fundOptions = (m?: ExpenseMeta) => (m?.funds ?? []).filter((f) => f.active).map((f) => ({ value: f.id, label: `${f.code} – ${f.name} (dư ${money(f.balance)})` }));

/* ---------------- Hộp nhập lý do (từ chối, mở khoá, huỷ...) ---------------- */
export function useReasonPrompt() {
  const { modal, message } = App.useApp();
  return useCallback(
    (title: string, opts: { okText?: string; danger?: boolean; optional?: boolean; content?: React.ReactNode } = {}) =>
      new Promise<string | null>((resolve) => {
        let value = '';
        modal.confirm({
          title,
          icon: null,
          content: (
            <div className="vhr-stack">
              {opts.content}
              <Input.TextArea autoFocus rows={3} placeholder={opts.optional ? 'Ghi chú (không bắt buộc)' : 'Lý do (bắt buộc)'} onChange={(e) => (value = e.target.value)} />
            </div>
          ),
          okText: opts.okText ?? 'Xác nhận',
          okButtonProps: { danger: opts.danger },
          cancelText: 'Huỷ',
          onOk: () => {
            if (!opts.optional && value.trim().length < 3) { void message.warning('Cần nhập lý do (ít nhất 3 ký tự).'); return Promise.reject(new Error('reason')); }
            resolve(value.trim());
          },
          onCancel: () => resolve(null),
        });
      }),
    [modal, message],
  );
}

/** Thông báo lỗi; lỗi quỹ âm (NEGATIVE_FUND) hỏi xác nhận rồi gọi lại với confirmNegative. */
export function useFundAware() {
  const { message, modal } = App.useApp();
  return useCallback(
    async <T,>(run: (confirmNegative?: boolean) => Promise<T>): Promise<T | undefined> => {
      try {
        return await run();
      } catch (e) {
        const body = (e as ApiError).body as { code?: string } | undefined;
        if (e instanceof ApiError && body?.code === 'NEGATIVE_FUND') {
          const ok = await new Promise<boolean>((resolve) =>
            modal.confirm({ title: 'Quỹ sẽ bị âm', content: e.message, okText: 'Vẫn ghi nhận', okButtonProps: { danger: true }, cancelText: 'Huỷ', onOk: () => resolve(true), onCancel: () => resolve(false) }),
          );
          if (ok) {
            try { return await run(true); } catch (e2) { message.error((e2 as Error).message); }
          }
          return undefined;
        }
        message.error((e as Error).message);
        return undefined;
      }
    },
    [message, modal],
  );
}

/* ---------------- Tham số danh sách trên URL ---------------- */
export function useUrlState(defaultSize = 20) {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const size = Number(params.get('size')) || defaultSize;
  const set = useCallback(
    (patch: Record<string, string | number | undefined | null>) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (!('page' in patch)) next.delete('page');
        for (const [k, v] of Object.entries(patch)) {
          if (v === undefined || v === null || v === '') next.delete(k);
          else next.set(k, String(v));
        }
        return next;
      }, { replace: true }),
    [setParams],
  );
  return { get, page, size, set, setPage: (p: number, s: number) => set({ page: p, size: s }), params };
}

/** Thao tác trong menu ⋮: chặn sự kiện lan tới dòng. */
export const act = (fn: () => void) => ({ domEvent }: { domEvent: { stopPropagation: () => void } }) => {
  domEvent.stopPropagation();
  fn();
};

/** Hộp thoại chọn quỹ + ngày (thanh toán tạm ứng, thu hồi, chi bổ sung, hoàn tiền). */
export function FundDialog({
  open, title, meta, okText, amountLabel, defaultAmount, maxAmount, withMethod, onClose, onSubmit,
}: {
  open: boolean; title: string; meta?: ExpenseMeta; okText: string; amountLabel?: string; defaultAmount?: number; maxAmount?: number; withMethod?: boolean;
  onClose: () => void; onSubmit: (v: { fund_id?: number; date: string; amount?: number; pay_method?: string }) => Promise<unknown>;
}) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const method = Form.useWatch('pay_method', form);
  return (
    <Modal
      open={open} title={title} okText={okText} cancelText="Huỷ" destroyOnHidden confirmLoading={saving} onCancel={onClose}
      onOk={() => form.validateFields().then(async (v) => { setSaving(true); try { await onSubmit(v); } finally { setSaving(false); } })}
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ date: meta?.today, amount: defaultAmount, pay_method: 'fund' }}>
        {withMethod && (
          <Form.Item name="pay_method" label="Hình thức chi">
            <Select options={[{ value: 'fund', label: 'Xuất từ quỹ tiền mặt' }, { value: 'bank', label: 'Chuyển khoản / nguồn khác (không qua quỹ)' }]} />
          </Form.Item>
        )}
        {(!withMethod || method === 'fund') && (
          <Form.Item name="fund_id" label="Quỹ" rules={[{ required: true, message: 'Chọn quỹ' }]}>
            <Select {...selectProps} options={fundOptions(meta)} />
          </Form.Item>
        )}
        <Form.Item name="date" label="Ngày" rules={[{ required: true }]} getValueProps={(v) => ({ value: v })}>
          <Input type="date" />
        </Form.Item>
        {amountLabel && (
          <Form.Item name="amount" label={amountLabel} extra={maxAmount ? `Tối đa ${money(maxAmount)} đ` : undefined} rules={[{ required: true, message: 'Nhập số tiền' }]}>
            <MoneyInput max={maxAmount} />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
