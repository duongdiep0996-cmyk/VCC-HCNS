import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Radio, Row, Select, Skeleton, Space } from 'antd';
import {
  AuditOutlined, CheckCircleOutlined, CheckOutlined, CloseCircleOutlined, DeleteOutlined, DollarOutlined, EditOutlined, MinusCircleOutlined, PlusOutlined,
  PrinterOutlined, SaveOutlined, SendOutlined, UnlockOutlined,
} from '@ant-design/icons';
import { api } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { ResponsiveTable, StatusPill, empty } from '@/components/list/ListParts';
import { fmtDate } from '@/utils/format';
import { AttachmentList, HistoryCard, type Attachment, type HistoryItem } from './DocParts';
import { printTable } from './print';
import {
  FundDialog, MoneyInput, MoneyText, PAY_METHODS, STL_STATUS, StlStatus, categoryOptions, companyOptions, departmentOptions, fundOptions, money, periodOptions, selectProps,
  staffOptions, useExpenseMeta, useExpenseRefresh, useFundAware, useReasonPrompt, type ExpenseMeta,
} from './shared';

/*
 * PHIẾU HOÀN ỨNG: kê khai chi thực tế theo mã chi phí (gắn phiếu tạm ứng hoặc chi thẳng), mỗi dòng có hình thức thanh
 * toán (tiền tạm ứng / quỹ / chuyển khoản / tự chi) và phân bổ phòng ban (theo số tiền hoặc %), cảnh báo chi vượt,
 * chứng từ theo phiếu và theo dòng; trình duyệt → kiểm tra → duyệt (ghi sổ quỹ các dòng chi từ quỹ) → mở khoá có lý do.
 */

interface Alloc { department_id: number; amount?: number | null; percent?: number | null; percent_bp?: number | null; department_code?: string; department_name?: string; is_common?: number }
interface StlLine {
  id?: number; category_id: number; category_code?: string; category_name?: string; description?: string; amount: number; incurred_date?: string; pay_method: string; fund_id?: number | null; fund_code?: string;
  invoice_no?: string; staff_id?: number | null; staff_name?: string; note?: string; allocations: Alloc[]; attachments?: Attachment[]; fund_txn?: { code: string } | null; alloc_mode?: 'amount' | 'percent';
}
interface Progress { category_id: number; code: string; name: string; advance: number; settled: number; pending: number; remaining: number; extra?: boolean }
interface StlDetail {
  id: number; code: string; status: string; advance_id?: number | null; advance_code?: string; period_id: number; period_name: string; period_status: string; company_id: number; company_code: string;
  payer_staff_id?: number; payer_name?: string; settle_date: string; content?: string; note?: string; total: number; created_by_name?: string; approved_by_name?: string; checked_at?: string;
  cancel_reason?: string; reimburse_txn_id?: number | null; lines: StlLine[]; warnings: { level: string; code: string; text: string }[]; progress: Progress[];
  txns: { id: number; code: string; fund_code: string; kind: string; amount: number; direction: number; txn_date: string; status: string }[]; history: HistoryItem[]; attachments: Attachment[];
}
interface AdvProgress { advance: { id: number; code: string; total: number; period_id: number; company_id: number; receiver_staff_id?: number; content?: string; status: string }; lines: { id: number; category_id: number; amount: number; description?: string }[]; progress: Progress[] }

export default function SettlementDetailPage() {
  const { id } = useParams();
  if (id === 'new') return <SettlementForm />;
  return <SettlementView key={id} id={Number(id)} />;
}

/* ---------------- Lập / sửa ---------------- */
function SettlementForm({ data, onDone }: { data?: StlDetail; onDone?: () => void }) {
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const refresh = useExpenseRefresh();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const advanceId = Form.useWatch('advance_id', form) as number | undefined;
  const lines = (Form.useWatch('lines', form) ?? []) as StlLine[];
  const prog = useQuery({
    queryKey: ['exp-adv-progress', advanceId, data?.id],
    queryFn: () => api.get<AdvProgress>(`/api/expense/advances/${advanceId}/progress`, { exclude: data?.id }),
    enabled: !!advanceId,
  });
  const advances = useQuery({
    queryKey: ['exp-advances', 'open-for-settlement'],
    queryFn: () => api.get<{ rows: { id: number; code: string; content?: string; receiver_name?: string; total: number; status: string }[] }>('/api/expense/advances', { status: 'paid,settling' }),
    enabled: !data,
  });

  useEffect(() => {
    if (data) {
      form.setFieldsValue({
        ...data,
        lines: data.lines.map((l) => {
          const byPct = l.allocations.length > 0 && l.allocations.every((a) => a.percent_bp != null);
          return { ...l, alloc_mode: byPct ? 'percent' : 'amount', allocations: l.allocations.map((a) => ({ department_id: a.department_id, amount: byPct ? undefined : a.amount, percent: byPct ? (a.percent_bp ?? 0) / 100 : undefined })) };
        }),
      });
    } else if (meta) {
      const adv = params.get('advance_id');
      form.setFieldsValue({ advance_id: adv ? +adv : undefined, settle_date: meta.today, company_id: meta.companies.find((c) => c.active)?.id, period_id: meta.periods.find((p) => p.status === 'open')?.id, lines: [] });
    }
  }, [data, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  // Chọn phiếu tạm ứng (khi lập mới): gợi ý sẵn mỗi mã một dòng với số còn lại, người thanh toán = người nhận tiền
  useEffect(() => {
    if (data || !prog.data) return;
    const p = prog.data;
    if (!form.getFieldValue('payer_staff_id')) form.setFieldValue('payer_staff_id', p.advance.receiver_staff_id);
    if (!form.getFieldValue('content')) form.setFieldValue('content', p.advance.content ? `Hoàn ứng: ${p.advance.content}` : undefined);
    if (!(form.getFieldValue('lines') ?? []).length) {
      form.setFieldValue('lines', p.lines.map((l) => ({
        category_id: l.category_id, description: l.description, amount: Math.max(0, p.progress.find((x) => x.category_id === l.category_id)?.remaining ?? l.amount) || undefined,
        pay_method: 'advance', alloc_mode: 'amount', allocations: [{ department_id: undefined }],
      })));
    }
  }, [prog.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = lines.reduce((s, l) => s + (Number(l?.amount) || 0), 0);
  const save = async () => {
    const v = await form.validateFields();
    const body = {
      ...v,
      advance_id: v.advance_id ?? null,
      lines: ((v.lines ?? []) as StlLine[]).map((l) => ({
        ...l,
        alloc_mode: undefined,
        allocations: (l.allocations ?? []).map((a) => (l.alloc_mode === 'percent' ? { department_id: a.department_id, percent: a.percent } : { department_id: a.department_id, amount: a.amount })),
      })),
    };
    if (!body.lines.length) { message.error('Phiếu hoàn ứng phải có ít nhất một dòng chi phí.'); return; }
    setSaving(true);
    try {
      if (data) { await api.put(`/api/expense/settlements/${data.id}`, body); message.success('Đã lưu phiếu.'); refresh('exp-settlements', 'exp-stl'); onDone?.(); }
      else { const r = await api.post<{ id: number; code: string }>('/api/expense/settlements', body); message.success(`Đã tạo phiếu ${r.code} (nháp).`); refresh('exp-settlements', 'exp-adv'); navigate(`/expense/settlements/${r.id}`, { replace: true }); }
    } catch (e) { message.error((e as Error).message); } finally { setSaving(false); }
  };

  const keepCats = data?.lines.map((l) => l.category_id) ?? [];
  const keepDepts = data?.lines.flatMap((l) => l.allocations.map((a) => a.department_id)) ?? [];
  const hasAdvance = !!advanceId;
  const content = (
    <Form form={form} layout="vertical" className="vhr-stack">
      <Card title="Thông tin phiếu">
        <Row gutter={12}>
          <Col xs={24} md={10}>
            <Form.Item name="advance_id" label="Phiếu tạm ứng liên quan" extra={hasAdvance ? 'Kỳ và công ty lấy theo phiếu tạm ứng.' : 'Bỏ trống nếu chi thẳng (không qua tạm ứng).'}>
              <Select {...selectProps} disabled={!!data} placeholder="Không qua tạm ứng"
                options={data ? [{ value: data.advance_id, label: data.advance_code }] : [
                  ...(advances.data?.rows ?? []).map((a) => ({ value: a.id, label: `${a.code} – ${a.receiver_name ?? ''} – ${money(a.total)} đ${a.content ? ` – ${a.content}` : ''}` })),
                  // Phiếu mở từ liên kết nhưng không còn nhận hoàn ứng (đã chốt...): vẫn hiện mã để người dùng thấy, máy chủ sẽ báo lý do khi lưu
                  ...(prog.data && !(advances.data?.rows ?? []).some((a) => a.id === prog.data!.advance.id) ? [{ value: prog.data.advance.id, label: `${prog.data.advance.code} (không nhận thêm hoàn ứng)` }] : []),
                ]}
                onChange={() => form.setFieldValue('lines', [])}
              />
            </Form.Item>
          </Col>
          {!hasAdvance && <Col xs={24} md={7}><Form.Item name="period_id" label="Kỳ quản lý" rules={[{ required: true, message: 'Chọn kỳ' }]}><Select {...selectProps} options={periodOptions(meta, (p) => ['open', 'pending'].includes(p.status))} /></Form.Item></Col>}
          {!hasAdvance && <Col xs={24} md={7}><Form.Item name="company_id" label="Công ty" rules={[{ required: true }]}><Select {...selectProps} options={companyOptions(meta)} /></Form.Item></Col>}
          <Col xs={24} md={hasAdvance ? 7 : 8}><Form.Item name="code" label="Mã phiếu" extra={data ? undefined : 'Bỏ trống: tự đánh số HU-YYYYMM-###'}><Input /></Form.Item></Col>
          <Col xs={12} md={hasAdvance ? 7 : 8}><Form.Item name="settle_date" label="Ngày hoàn ứng" rules={[{ required: true }]}><Input type="date" /></Form.Item></Col>
          <Col xs={12} md={8}><Form.Item name="payer_staff_id" label="Người thực hiện thanh toán"><Select {...selectProps} options={staffOptions(meta)} /></Form.Item></Col>
          <Col xs={24} md={16}><Form.Item name="content" label="Nội dung"><Input /></Form.Item></Col>
        </Row>
      </Card>
      {hasAdvance && prog.data && (
        <Card title={`Tạm ứng ${prog.data.advance.code}: ${money(prog.data.advance.total)} đ – tình hình theo mã (không tính phiếu này)`}>
          <ResponsiveTable<Progress> rowKey="category_id" pagination={false} dataSource={prog.data.progress} columns={[
            { title: 'Mã chi phí', dataIndex: 'code' }, { title: 'Tên chi phí', dataIndex: 'name' },
            { title: 'Tạm ứng', dataIndex: 'advance', align: 'right', render: (x) => money(x) },
            { title: 'Đã hoàn ứng / chờ duyệt', key: 's', align: 'right', render: (_, r) => money(r.settled + r.pending) },
            { title: 'Còn lại', dataIndex: 'remaining', align: 'right', render: (x) => <MoneyText v={x} strong /> },
          ]} />
        </Card>
      )}
      <Card title="Chi phí thực tế" extra={<span>Tổng chi thực tế: <MoneyText v={total} strong /> đ</span>}>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <div className="exp-lines">
              {fields.map((f, i) => (
                <SettlementLineEditor key={f.key} name={f.name} index={i} meta={meta} hasAdvance={hasAdvance} keepCats={keepCats} keepDepts={keepDepts} progress={prog.data?.progress} onRemove={() => remove(f.name)} />
              ))}
              <div>
                <Button icon={<PlusOutlined />} onClick={() => add({ pay_method: hasAdvance ? 'advance' : 'fund', alloc_mode: 'amount', allocations: [{}] })}>Thêm dòng chi phí</Button>
              </div>
            </div>
          )}
        </Form.List>
      </Card>
      <div className="vhr-form-actions">
        <Button onClick={() => (data ? onDone?.() : navigate(-1))}>Huỷ</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void save()}>Lưu nháp</Button>
      </div>
    </Form>
  );
  if (data) return content;
  return <Page title="Tạo phiếu hoàn ứng" subtitle="Kê khai chi phí thực tế, hình thức thanh toán và phân bổ phòng ban cho từng dòng.">{content}</Page>;
}

function SettlementLineEditor({ name, index, meta, hasAdvance, keepCats, keepDepts, progress, onRemove }: {
  name: number; index: number; meta?: ExpenseMeta; hasAdvance: boolean; keepCats: number[]; keepDepts: number[]; progress?: Progress[]; onRemove: () => void;
}) {
  const form = Form.useFormInstance();
  const line = (Form.useWatch(['lines', name], form) ?? {}) as StlLine;
  const allocs = line.allocations ?? [];
  const mode = line.alloc_mode ?? 'amount';
  const allocTotal = mode === 'percent' ? allocs.reduce((s, a) => s + (Number(a?.percent) || 0), 0) : allocs.reduce((s, a) => s + (Number(a?.amount) || 0), 0);
  const ok = mode === 'percent' ? Math.abs(allocTotal - 100) < 1e-9 : allocTotal === (Number(line.amount) || 0);
  const p = progress?.find((x) => x.category_id === line.category_id);
  const over = hasAdvance && line.category_id && (!p ? 'Ngoài danh sách tạm ứng' : line.amount > p.remaining ? `Vượt còn lại ${money(line.amount - p.remaining)} đ` : null);
  const methods = Object.entries(PAY_METHODS).filter(([k]) => (hasAdvance ? k !== 'personal' : k !== 'advance')).map(([value, label]) => ({ value, label }));
  return (
    <div className="exp-sline">
      <div className="exp-line">
        <span className="exp-line-no">{index + 1}</span>
        <Form.Item name={[name, 'category_id']} label="Mã chi phí" rules={[{ required: true, message: 'Chọn mã' }]} className="exp-w-cat"><Select {...selectProps} options={categoryOptions(meta, keepCats)} /></Form.Item>
        <Form.Item name={[name, 'amount']} label="Số tiền thực tế" rules={[{ required: true, message: 'Nhập số tiền' }]} className="exp-w-money" extra={over ? <span className="exp-warn">{over}</span> : undefined}><MoneyInput /></Form.Item>
        <Form.Item name={[name, 'description']} label="Nội dung chi thực tế" className="exp-w-grow"><Input /></Form.Item>
        <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xoá dòng" onClick={onRemove} className="exp-line-del" />
      </div>
      <div className="exp-line exp-line-sub">
        <Form.Item name={[name, 'incurred_date']} label="Ngày phát sinh" className="exp-w-date"><Input type="date" /></Form.Item>
        <Form.Item name={[name, 'pay_method']} label="Hình thức thanh toán" rules={[{ required: true }]} className="exp-w-cat"><Select options={methods} /></Form.Item>
        {line.pay_method === 'fund' && <Form.Item name={[name, 'fund_id']} label="Quỹ đã chi" rules={[{ required: true, message: 'Chọn quỹ' }]} className="exp-w-cat"><Select {...selectProps} options={fundOptions(meta)} /></Form.Item>}
        <Form.Item name={[name, 'invoice_no']} label="Số hoá đơn / chứng từ" className="exp-w-money"><Input /></Form.Item>
        <Form.Item name={[name, 'staff_id']} label="Nhân sự liên quan" className="exp-w-cat"><Select {...selectProps} options={staffOptions(meta)} /></Form.Item>
      </div>
      <div className="exp-alloc">
        <Space wrap className="exp-alloc-head">
          <strong>Phân bổ phòng ban</strong>
          <Form.Item name={[name, 'alloc_mode']} noStyle>
            <Radio.Group size="small" optionType="button" options={[{ value: 'amount', label: 'Theo số tiền' }, { value: 'percent', label: 'Theo tỷ lệ %' }]} />
          </Form.Item>
          <span className={ok ? 'exp-pos' : 'exp-neg'}>
            {mode === 'percent' ? `Tổng ${allocTotal.toLocaleString('vi-VN')}% / 100%` : `Đã phân bổ ${money(allocTotal)} / ${money(Number(line.amount) || 0)} đ`}
          </span>
          {allocs.length === 1 && mode === 'amount' && !ok && (
            <Button size="small" onClick={() => form.setFieldValue(['lines', name, 'allocations', 0, 'amount'], Number(line.amount) || 0)}>Gán toàn bộ</Button>
          )}
        </Space>
        <Form.List name={[name, 'allocations']}>
          {(fs, { add, remove }) => (
            <>
              {fs.map((af) => (
                <div className="exp-line" key={af.key}>
                  <Form.Item name={[af.name, 'department_id']} rules={[{ required: true, message: 'Chọn phòng ban' }]} className="exp-w-grow"><Select {...selectProps} placeholder="Phòng ban" options={departmentOptions(meta, keepDepts)} /></Form.Item>
                  {mode === 'percent' ? (
                    <Form.Item name={[af.name, 'percent']} rules={[{ required: true, message: 'Nhập %' }]} className="exp-w-pct"><InputNumber min={0.01} max={100} step={1} suffix="%" style={{ width: '100%' }} /></Form.Item>
                  ) : (
                    <Form.Item name={[af.name, 'amount']} rules={[{ required: true, message: 'Nhập số tiền' }]} className="exp-w-money"><MoneyInput /></Form.Item>
                  )}
                  <Button type="text" icon={<MinusCircleOutlined />} aria-label="Bỏ phòng ban" disabled={fs.length === 1} onClick={() => remove(af.name)} className="exp-line-del" />
                </div>
              ))}
              <div><Button size="small" icon={<PlusOutlined />} onClick={() => add({})}>Thêm phòng ban</Button></div>
            </>
          )}
        </Form.List>
      </div>
    </div>
  );
}

/* ---------------- Chi tiết ---------------- */
function SettlementView({ id }: { id: number }) {
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const refresh = useExpenseRefresh();
  const { message } = App.useApp();
  const reason = useReasonPrompt();
  const fundAware = useFundAware();
  const [editing, setEditing] = useState(false);
  const [reimbursing, setReimbursing] = useState(false);
  const q = useQuery({ queryKey: ['exp-stl', id], queryFn: () => api.get<StlDetail>(`/api/expense/settlements/${id}`) });
  const v = q.data;
  const reload = () => { void q.refetch(); refresh('exp-settlements', 'exp-adv', 'exp-reconcile'); };
  const personal = useMemo(() => (v?.lines ?? []).filter((l) => l.pay_method === 'personal').reduce((s, l) => s + l.amount, 0), [v]);

  if (q.error) return <Page title="Phiếu hoàn ứng"><Alert type="error" showIcon title={(q.error as Error).message} /></Page>;
  if (!v) return <Page title="Phiếu hoàn ứng"><Skeleton active /></Page>;
  if (editing) return <Page title={`Sửa phiếu hoàn ứng ${v.code}`}><SettlementForm data={v} onDone={() => { setEditing(false); reload(); }} /></Page>;

  const s = v.status;
  const run = async (action: string, label: string, opts: { reason?: boolean; danger?: boolean } = {}) => {
    let body: Record<string, unknown> = {};
    if (opts.reason) { const why = await reason(`${label} phiếu ${v.code}`, { okText: label, danger: opts.danger }); if (why === null) return; body = { reason: why }; }
    const r = await fundAware((confirmNegative) => api.post<{ warnings?: { text: string }[] }>(`/api/expense/settlements/${v.id}/${action}`, { ...body, confirmNegative }));
    if (r !== undefined) {
      message.success(`${label}: ${v.code}.`);
      r?.warnings?.forEach((w) => message.warning(w.text, 6));
      reload();
    }
  };
  const doPrint = () =>
    printTable({
      title: 'BẢNG KÊ THANH TOÁN / HOÀN ỨNG', company: meta?.companies.find((c) => c.id === v.company_id)?.name, subtitle: `Số: ${v.code} – ${v.period_name}`,
      info: [['Phiếu tạm ứng', v.advance_code ?? 'Không qua tạm ứng'], ['Người thanh toán', v.payer_name ?? ''], ['Ngày hoàn ứng', fmtDate(v.settle_date)], ['Nội dung', v.content ?? ''], ['Trạng thái', STL_STATUS[s]]],
      columns: [{ key: 'tt', header: 'TT' }, { key: 'category_code', header: 'Mã CP' }, { key: 'category_name', header: 'Tên chi phí' }, { key: 'description', header: 'Nội dung' }, { key: 'incurred_date', header: 'Ngày', type: 'date' }, { key: 'invoice_no', header: 'Số HĐ' }, { key: 'method', header: 'Thanh toán' }, { key: 'alloc', header: 'Phân bổ' }, { key: 'amount', header: 'Số tiền (đ)', type: 'money' }],
      rows: [...v.lines.map((l, i) => ({ ...l, tt: i + 1, method: PAY_METHODS[l.pay_method] + (l.fund_code ? ` ${l.fund_code}` : ''), alloc: l.allocations.map((a) => `${a.department_code}: ${money(a.amount)}`).join('; ') })), { category_name: 'TỔNG CỘNG', amount: v.total, _bold: true }],
      signatures: ['Người thanh toán', 'Người kiểm tra', 'Người phê duyệt', 'Kế toán / Thủ quỹ'],
    }) || message.warning('Trình duyệt chặn cửa sổ in – cho phép cửa sổ bật lên rồi thử lại.');

  return (
    <Page
      title={<>Phiếu hoàn ứng {v.code} <StlStatus s={s} /></>}
      subtitle={`${v.period_name} · ${v.company_code} · ${v.advance_code ? `Tạm ứng ${v.advance_code}` : 'Không qua tạm ứng'} · Lập bởi ${v.created_by_name ?? ''}`}
      actions={
        <HeadActions
          compact
          items={[
            { key: 'print', icon: <PrinterOutlined />, label: 'In / PDF', onClick: doPrint },
            !!v.advance_id && { key: 'adv', icon: <CheckOutlined />, label: `Mở phiếu tạm ứng ${v.advance_code}`, onClick: () => navigate(`/expense/advances/${v.advance_id}`) },
            !!v.advance_id && { key: 'rec', icon: <CheckOutlined />, label: 'Đối chiếu tạm ứng', onClick: () => navigate(`/expense/reconcile/${v.advance_id}`) },
            s === 'draft' && can('expense.create') && { key: 'edit', icon: <EditOutlined />, label: 'Sửa', onClick: () => setEditing(true) },
            s === 'pending' && can('expense.check') && !v.checked_at && { key: 'check', icon: <AuditOutlined />, label: 'Đã kiểm tra', onClick: () => void run('check', 'Đã kiểm tra') },
            s === 'pending' && (can('expense.approve') || can('expense.check')) && { key: 'reject', icon: <CloseCircleOutlined />, label: 'Từ chối', onClick: () => void run('reject', 'Từ chối', { reason: true, danger: true }) },
            s === 'approved' && can('expense.unlock') && { key: 'unlock', icon: <UnlockOutlined />, label: 'Mở khoá để sửa', onClick: () => void run('unlock', 'Mở khoá', { reason: true }) },
            ['draft', 'pending'].includes(s) && can('expense.create') && { key: 'cancel', icon: <DeleteOutlined />, label: 'Huỷ phiếu', onClick: () => void run('cancel', 'Huỷ phiếu', { reason: true, danger: true }) },
            s === 'approved' && personal > 0 && !v.reimburse_txn_id && can('fund.manage') && { key: 'reimb', icon: <DollarOutlined />, label: `Hoàn tiền người thanh toán (${money(personal)} đ)`, short: 'Hoàn tiền', onClick: () => setReimbursing(true) },
            s === 'draft' && can('expense.create') && { key: 'submit', primary: true, icon: <SendOutlined />, label: 'Trình duyệt', onClick: () => void run('submit', 'Trình duyệt') },
            s === 'pending' && can('expense.approve') && { key: 'approve', primary: true, icon: <CheckCircleOutlined />, label: 'Phê duyệt', onClick: () => void run('approve', 'Phê duyệt') },
          ]}
        />
      }
    >
      <div className="vhr-stack">
        {['approved', 'locked'].includes(v.period_status) && <Alert type="info" showIcon title={`Kỳ ${v.period_name} đã ${v.period_status === 'locked' ? 'khoá' : 'duyệt'} – không thể thay đổi phiếu.`} />}
        {s === 'cancelled' && v.cancel_reason && <Alert type="error" showIcon title={`Đã huỷ: ${v.cancel_reason}`} />}
        {v.warnings.map((w) => <Alert key={w.text} type={w.level === 'warning' ? 'warning' : 'info'} showIcon title={w.text} />)}
        <Card title="Thông tin phiếu">
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }} items={[
            { label: 'Người thanh toán', children: v.payer_name || empty },
            { label: 'Ngày hoàn ứng', children: fmtDate(v.settle_date) },
            { label: 'Tổng chi thực tế', children: <MoneyText v={v.total} strong /> },
            { label: 'Nội dung', children: v.content || empty },
            { label: 'Kiểm tra', children: v.checked_at ? 'Đã kiểm tra' : empty },
            { label: 'Người duyệt', children: v.approved_by_name || empty },
            ...(personal ? [{ label: 'Người thanh toán tự chi', children: <>{money(personal)} đ · {v.reimburse_txn_id ? 'đã hoàn tiền' : 'chưa hoàn tiền'}</> }] : []),
          ]} />
        </Card>
        <Card title="Chi tiết chi phí thực tế">
          <ResponsiveTable<StlLine>
            rowKey="id" pagination={false} dataSource={v.lines}
            columns={[
              { title: 'Mã chi phí', dataIndex: 'category_code', render: (c) => <strong>{c}</strong> },
              { title: 'Tên chi phí', dataIndex: 'category_name' },
              { title: 'Nội dung', dataIndex: 'description', render: (x) => x || empty },
              { title: 'Ngày phát sinh', dataIndex: 'incurred_date', render: (x) => fmtDate(x) || empty },
              { title: 'Thanh toán', key: 'm', render: (_, l) => <>{PAY_METHODS[l.pay_method]}{l.fund_code ? ` ${l.fund_code}` : ''}{l.fund_txn ? <div className="vhr-muted">{l.fund_txn.code}</div> : null}</> },
              { title: 'Số hoá đơn', dataIndex: 'invoice_no', render: (x) => x || empty },
              { title: 'Phân bổ phòng ban', key: 'a', render: (_, l) => l.allocations.map((a) => <div key={a.department_id}>{a.department_code}: {money(a.amount)}{a.percent_bp != null ? ` (${a.percent_bp / 100}%)` : ''}</div>) },
              { title: 'Chứng từ', key: 'f', render: (_, l) => (l.attachments?.length ? l.attachments.map((a) => <div key={a.id}><a href={`/api/expense/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.file_name}</a></div>) : <LineUpload lineId={l.id!} canEdit={can('expense.create') && s !== 'cancelled'} onDone={reload} />) },
              { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: (x) => <strong>{money(x)}</strong> },
            ]}
          />
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}><AttachmentList entity="settlement" id={v.id} items={v.attachments} canEdit={can('expense.create') && s !== 'cancelled'} onChange={reload} title="Chứng từ của phiếu (hoá đơn, biên nhận, bảng kê…)" /></Col>
          <Col xs={24} lg={12}><HistoryCard items={v.history} status={STL_STATUS} /></Col>
          {v.txns.length > 0 && (
            <Col span={24}>
              <Card title="Giao dịch quỹ sinh từ phiếu">
                <ResponsiveTable rowKey="id" pagination={false} dataSource={v.txns} columns={[
                  { title: 'Mã giao dịch', dataIndex: 'code' }, { title: 'Quỹ', dataIndex: 'fund_code' }, { title: 'Ngày', dataIndex: 'txn_date', render: fmtDate },
                  { title: 'Loại', dataIndex: 'kind', render: (k) => meta?.fundKinds[k]?.name ?? k },
                  { title: 'Số tiền', key: 'a', align: 'right', render: (_, t) => <MoneyText v={t.direction * t.amount} /> },
                  { title: 'Trạng thái', dataIndex: 'status', render: (x) => (x === 'active' ? <StatusPill text="Hiệu lực" tone="green" /> : <StatusPill text="Đã huỷ" tone="grey" />) },
                ]} />
              </Card>
            </Col>
          )}
        </Row>
      </div>
      <FundDialog
        open={reimbursing} title={`Hoàn tiền cho người thanh toán – ${money(personal)} đ`} okText="Chi hoàn tiền" meta={meta} onClose={() => setReimbursing(false)}
        onSubmit={async (x) => {
          const r = await fundAware((confirmNegative) => api.post(`/api/expense/settlements/${v.id}/reimburse`, { fund_id: x.fund_id, txn_date: x.date, confirmNegative }));
          if (r) { message.success('Đã ghi phiếu chi hoàn tiền.'); setReimbursing(false); reload(); }
        }}
      />
    </Page>
  );
}

function LineUpload({ lineId, canEdit, onDone }: { lineId: number; canEdit: boolean; onDone: () => void }) {
  const { message } = App.useApp();
  if (!canEdit) return <span className="exp-warn">Chưa có</span>;
  return (
    <label className="exp-upload-link">
      <input type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const fd = new FormData(); fd.append('files', f);
        try { await api.form(`/api/expense/attachments/settlement_line/${lineId}`, fd); onDone(); } catch (err) { message.error((err as Error).message); }
      }} />
      <PlusOutlined /> Đính kèm
    </label>
  );
}
