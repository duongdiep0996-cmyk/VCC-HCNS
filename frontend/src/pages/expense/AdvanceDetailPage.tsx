import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, Modal, Row, Select, Skeleton } from 'antd';
import {
  CheckCircleOutlined, CheckOutlined, CloseCircleOutlined, CopyOutlined, DeleteOutlined, DollarOutlined, EditOutlined, FileDoneOutlined, PlusOutlined,
  PrinterOutlined, RollbackOutlined, SaveOutlined, SendOutlined, UnlockOutlined, AuditOutlined,
} from '@ant-design/icons';
import { api } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { ResponsiveTable, StatusPill, empty } from '@/components/list/ListParts';
import { fmtDate } from '@/utils/format';
import { AttachmentList, HistoryCard, type Attachment, type HistoryItem } from './DocParts';
import { printTable } from './print';
import {
  ADV_STATUS, AdvStatus, FundDialog, MoneyInput, MoneyText, StlStatus, categoryOptions, companyOptions, money, periodOptions, selectProps, staffOptions,
  useExpenseMeta, useExpenseRefresh, useFundAware, useReasonPrompt,
} from './shared';

/*
 * PHIẾU TẠM ỨNG: lập / sửa (nháp, nhiều dòng mã chi phí) và chi tiết (trình duyệt → kiểm tra → duyệt → thanh toán từ
 * quỹ hoặc chuyển khoản; từ chối, mở khoá, huỷ có lý do), tình hình hoàn ứng theo mã, giao dịch quỹ, chứng từ, lịch sử.
 */

interface AdvLine { id?: number; category_id: number; category_code?: string; category_name?: string; amount: number; description?: string; note?: string; category_active?: number }
interface Progress { category_id: number; code: string; name: string; advance: number; settled: number; pending: number; remaining: number; extra?: boolean }
interface AdvDetail {
  id: number; code: string; status: string; period_id: number; period_name: string; period_status: string; company_id: number; company_code: string; voucher_date: string; pay_request_date?: string;
  requester_staff_id?: number; receiver_staff_id?: number; requester_name?: string; receiver_name?: string; content?: string; note?: string; total: number; settled: number;
  pay_method?: string; fund_code?: string; paid_date?: string; created_by_name?: string; approved_by_name?: string; checked_at?: string; cancel_reason?: string;
  lines: AdvLine[]; progress: Progress[]; settlements: { id: number; code: string; status: string; settle_date: string; total: number }[];
  txns: { id: number; code: string; fund_code: string; kind: string; amount: number; direction: number; txn_date: string; status: string }[];
  history: HistoryItem[]; attachments: Attachment[];
}

export default function AdvanceDetailPage() {
  const { id } = useParams();
  if (id === 'new') return <AdvanceForm />;
  return <AdvanceView key={id} id={Number(id)} />;
}

/* ---------------- Lập / sửa ---------------- */
function AdvanceForm({ data, onDone }: { data?: AdvDetail; onDone?: () => void }) {
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const refresh = useExpenseRefresh();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const lines = (Form.useWatch('lines', form) ?? []) as AdvLine[];
  const total = lines.reduce((s, l) => s + (Number(l?.amount) || 0), 0);

  useEffect(() => {
    if (data) form.setFieldsValue({ ...data, lines: data.lines.map((l) => ({ category_id: l.category_id, amount: l.amount, description: l.description, note: l.note })) });
    else if (meta) {
      const open = meta.periods.find((p) => p.status === 'open');
      form.setFieldsValue({ period_id: open?.id, company_id: meta.companies.find((c) => c.active)?.id, voucher_date: meta.today, lines: [{}] });
    }
  }, [data, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      const body = { ...v, lines: (v.lines as AdvLine[]).filter(Boolean) };
      if (data) { await api.put(`/api/expense/advances/${data.id}`, body); message.success('Đã lưu phiếu.'); refresh('exp-advances', 'exp-adv'); onDone?.(); }
      else { const r = await api.post<{ id: number; code: string }>('/api/expense/advances', body); message.success(`Đã tạo phiếu ${r.code} (nháp).`); refresh('exp-advances'); navigate(`/expense/advances/${r.id}`, { replace: true }); }
    } catch (e) { message.error((e as Error).message); } finally { setSaving(false); }
  };
  const keepCats = data?.lines.map((l) => l.category_id) ?? [];
  const content = (
    <Form form={form} layout="vertical" className="vhr-stack">
      <Card title="Thông tin phiếu">
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name="period_id" label="Kỳ quản lý" rules={[{ required: true, message: 'Chọn kỳ' }]}><Select {...selectProps} options={periodOptions(meta, (p) => ['open', 'pending'].includes(p.status))} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="company_id" label="Công ty" rules={[{ required: true, message: 'Chọn công ty' }]}><Select {...selectProps} options={companyOptions(meta)} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="code" label="Mã phiếu" extra={data ? undefined : 'Bỏ trống: tự đánh số TU-YYYYMM-###'}><Input /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="voucher_date" label="Ngày lập" rules={[{ required: true }]}><Input type="date" /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="pay_request_date" label="Ngày đề nghị thanh toán"><Input type="date" /></Form.Item></Col>
          <Col xs={24} md={6}><Form.Item name="requester_staff_id" label="Người đề nghị" rules={[{ required: true, message: 'Chọn người đề nghị' }]}><Select {...selectProps} options={staffOptions(meta)} /></Form.Item></Col>
          <Col xs={24} md={6}><Form.Item name="receiver_staff_id" label="Người nhận tiền"><Select {...selectProps} options={staffOptions(meta)} /></Form.Item></Col>
          <Col xs={24} md={14}><Form.Item name="content" label="Nội dung tạm ứng" rules={[{ required: true, message: 'Nhập nội dung' }]}><Input /></Form.Item></Col>
          <Col xs={24} md={10}><Form.Item name="note" label="Ghi chú"><Input /></Form.Item></Col>
        </Row>
      </Card>
      <Card title="Chi tiết theo mã chi phí" extra={<span>Tổng tạm ứng: <MoneyText v={total} strong /> đ</span>}>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <div className="exp-lines">
              {fields.map((f, i) => (
                <div className="exp-line" key={f.key}>
                  <span className="exp-line-no">{i + 1}</span>
                  <Form.Item name={[f.name, 'category_id']} label="Mã chi phí" rules={[{ required: true, message: 'Chọn mã' }]} className="exp-w-cat"><Select {...selectProps} options={categoryOptions(meta, keepCats)} /></Form.Item>
                  <Form.Item name={[f.name, 'amount']} label="Số tiền tạm ứng" rules={[{ required: true, message: 'Nhập số tiền' }, { validator: (_, v) => (v > 0 ? Promise.resolve() : Promise.reject(new Error('Phải lớn hơn 0'))) }]} className="exp-w-money"><MoneyInput /></Form.Item>
                  <Form.Item name={[f.name, 'description']} label="Nội dung chi tiết" className="exp-w-grow"><Input /></Form.Item>
                  <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xoá dòng" disabled={fields.length === 1} onClick={() => remove(f.name)} className="exp-line-del" />
                </div>
              ))}
              <div><Button icon={<PlusOutlined />} onClick={() => add({})}>Thêm dòng</Button></div>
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
  return <Page title="Tạo phiếu tạm ứng" subtitle="Phiếu được lưu ở trạng thái Nháp; trình duyệt khi đã đủ thông tin.">{content}</Page>;
}

/* ---------------- Chi tiết ---------------- */
function AdvanceView({ id }: { id: number }) {
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const refresh = useExpenseRefresh();
  const { message } = App.useApp();
  const reason = useReasonPrompt();
  const fundAware = useFundAware();
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [copying, setCopying] = useState(false);
  const q = useQuery({ queryKey: ['exp-adv', id], queryFn: () => api.get<AdvDetail>(`/api/expense/advances/${id}`) });
  const v = q.data;
  const reload = () => { void q.refetch(); refresh('exp-advances', 'exp-reconcile'); };

  if (q.error) return <Page title="Phiếu tạm ứng"><Alert type="error" showIcon title={(q.error as Error).message} /></Page>;
  if (!v) return <Page title="Phiếu tạm ứng"><Skeleton active /></Page>;
  if (editing) return <Page title={`Sửa phiếu tạm ứng ${v.code}`}><AdvanceForm data={v} onDone={() => { setEditing(false); reload(); }} /></Page>;

  const run = async (action: string, label: string, opts: { reason?: boolean; danger?: boolean } = {}) => {
    let body: Record<string, unknown> = {};
    if (opts.reason) { const why = await reason(`${label} phiếu ${v.code}`, { okText: label, danger: opts.danger }); if (why === null) return; body = { reason: why }; }
    try { await api.post(`/api/expense/advances/${v.id}/${action}`, body); message.success(`${label}: ${v.code}.`); reload(); } catch (e) { message.error((e as Error).message); }
  };
  const locked = ['approved', 'locked'].includes(v.period_status);
  const s = v.status;
  const doPrint = () =>
    printTable({
      title: 'GIẤY ĐỀ NGHỊ TẠM ỨNG', company: meta?.companies.find((c) => c.id === v.company_id)?.name, subtitle: `Số: ${v.code} – ${v.period_name}`,
      info: [['Người đề nghị', v.requester_name ?? ''], ['Người nhận tiền', v.receiver_name ?? ''], ['Ngày lập', fmtDate(v.voucher_date)], ['Nội dung', v.content ?? ''], ['Trạng thái', ADV_STATUS[s]], ['Ngày đề nghị thanh toán', fmtDate(v.pay_request_date)]],
      columns: [{ key: 'tt', header: 'TT' }, { key: 'category_code', header: 'Mã chi phí' }, { key: 'category_name', header: 'Tên chi phí' }, { key: 'description', header: 'Nội dung' }, { key: 'amount', header: 'Số tiền (đ)', type: 'money' }],
      rows: [...v.lines.map((l, i) => ({ ...l, tt: i + 1 })), { category_name: 'TỔNG CỘNG', amount: v.total, _bold: true }],
      signatures: ['Người đề nghị', 'Người kiểm tra', 'Người phê duyệt', 'Thủ quỹ'],
    }) || message.warning('Trình duyệt chặn cửa sổ in – cho phép cửa sổ bật lên rồi thử lại.');

  return (
    <Page
      title={<>Phiếu tạm ứng {v.code} <AdvStatus s={s} /></>}
      subtitle={`${v.period_name} · ${v.company_code} · Lập ${fmtDate(v.voucher_date)} bởi ${v.created_by_name ?? ''}`}
      actions={
        <HeadActions
          compact
          items={[
            { key: 'print', icon: <PrinterOutlined />, label: 'In / PDF', onClick: doPrint },
            can('expense.create') && { key: 'copy', icon: <CopyOutlined />, label: 'Sao chép sang kỳ khác', onClick: () => setCopying(true) },
            s === 'draft' && can('expense.create') && { key: 'edit', icon: <EditOutlined />, label: 'Sửa', onClick: () => setEditing(true) },
            s === 'pending' && can('expense.check') && !v.checked_at && { key: 'check', icon: <AuditOutlined />, label: 'Đã kiểm tra', onClick: () => void run('check', 'Đã kiểm tra') },
            s === 'pending' && (can('expense.approve') || can('expense.check')) && { key: 'reject', icon: <CloseCircleOutlined />, label: 'Từ chối', onClick: () => void run('reject', 'Từ chối', { reason: true, danger: true }) },
            s === 'approved' && can('expense.unlock') && { key: 'unlock', icon: <UnlockOutlined />, label: 'Mở khoá để sửa', onClick: () => void run('unlock', 'Mở khoá', { reason: true }) },
            s === 'paid' && can('expense.unlock') && { key: 'unpay', icon: <RollbackOutlined />, label: 'Huỷ ghi nhận đã chi', onClick: () => void run('unpay', 'Huỷ thanh toán', { reason: true, danger: true }) },
            (['draft', 'pending'].includes(s) && can('expense.create')) || (s === 'approved' && can('expense.unlock'))
              ? { key: 'cancel', icon: <DeleteOutlined />, label: 'Huỷ phiếu', onClick: () => void run('cancel', 'Huỷ phiếu', { reason: true, danger: true }) } : false,
            ['paid', 'settling'].includes(s) && can('expense.create') && { key: 'stl', icon: <FileDoneOutlined />, label: 'Lập hoàn ứng', onClick: () => navigate(`/expense/settlements/new?advance_id=${v.id}`) },
            ['paid', 'settling', 'settled'].includes(s) && { key: 'rec', icon: <CheckOutlined />, label: 'Đối chiếu', onClick: () => navigate(`/expense/reconcile/${v.id}`) },
            s === 'draft' && can('expense.create') && { key: 'submit', primary: true, icon: <SendOutlined />, label: 'Trình duyệt', onClick: () => void run('submit', 'Trình duyệt') },
            s === 'pending' && can('expense.approve') && { key: 'approve', primary: true, icon: <CheckCircleOutlined />, label: 'Phê duyệt', onClick: () => void run('approve', 'Phê duyệt') },
            s === 'approved' && can('fund.manage') && { key: 'pay', primary: true, icon: <DollarOutlined />, label: 'Thanh toán tạm ứng', short: 'Thanh toán', onClick: () => setPaying(true) },
          ]}
        />
      }
    >
      <div className="vhr-stack">
        {locked && <Alert type="info" showIcon title={`Kỳ ${v.period_name} đã ${v.period_status === 'locked' ? 'khoá' : 'duyệt'} – không thể thay đổi phiếu.`} />}
        {s === 'cancelled' && v.cancel_reason && <Alert type="error" showIcon title={`Đã huỷ: ${v.cancel_reason}`} />}
        <Card title="Thông tin phiếu">
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }} items={[
            { label: 'Người đề nghị', children: v.requester_name || empty },
            { label: 'Người nhận tiền', children: v.receiver_name || empty },
            { label: 'Ngày đề nghị thanh toán', children: fmtDate(v.pay_request_date) || empty },
            { label: 'Nội dung', children: v.content || empty },
            { label: 'Tổng tạm ứng', children: <MoneyText v={v.total} strong /> },
            { label: 'Đã hoàn ứng (đã duyệt)', children: <MoneyText v={v.settled} /> },
            { label: 'Thanh toán', children: v.paid_date ? `${fmtDate(v.paid_date)} · ${v.pay_method === 'fund' ? `Quỹ ${v.fund_code}` : 'Chuyển khoản / nguồn khác'}` : empty },
            { label: 'Kiểm tra', children: v.checked_at ? 'Đã kiểm tra' : empty },
            { label: 'Người duyệt', children: v.approved_by_name || empty },
            ...(v.note ? [{ label: 'Ghi chú', children: v.note }] : []),
          ]} />
        </Card>
        <Card title="Tình hình hoàn ứng theo mã chi phí">
          <ResponsiveTable<Progress>
            rowKey="category_id" pagination={false} dataSource={v.progress}
            columns={[
              { title: 'Mã chi phí', dataIndex: 'code', width: 110, render: (c, r) => <><strong>{c}</strong> {r.extra ? <StatusPill text="Ngoài tạm ứng" tone="orange" /> : null}</> },
              { title: 'Tên chi phí', dataIndex: 'name' },
              { title: 'Tạm ứng', dataIndex: 'advance', align: 'right', render: (x) => money(x) },
              { title: 'Đã hoàn ứng (duyệt)', dataIndex: 'settled', align: 'right', render: (x) => money(x) },
              { title: 'Đang chờ duyệt', dataIndex: 'pending', align: 'right', render: (x) => money(x) },
              { title: 'Còn lại', dataIndex: 'remaining', align: 'right', render: (x) => <MoneyText v={x} strong /> },
            ]}
          />
          <div className="vhr-card-foot">
            Dòng tạm ứng: {v.lines.map((l) => `${l.category_code} ${money(l.amount)}${l.description ? ` (${l.description})` : ''}`).join(' · ')}
          </div>
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <Card title="Phiếu hoàn ứng" extra={['paid', 'settling'].includes(s) && can('expense.create') && <Button icon={<PlusOutlined />} onClick={() => navigate(`/expense/settlements/new?advance_id=${v.id}`)}>Lập hoàn ứng</Button>}>
              <ResponsiveTable
                rowKey="id" pagination={false} dataSource={v.settlements} onRow={(r) => ({ onClick: () => navigate(`/expense/settlements/${r.id}`) })} rowClassName={() => 'vhr-row-clickable'}
                locale={{ emptyText: 'Chưa có phiếu hoàn ứng' }}
                columns={[{ title: 'Mã phiếu', dataIndex: 'code' }, { title: 'Ngày', dataIndex: 'settle_date', render: fmtDate }, { title: 'Số tiền', dataIndex: 'total', align: 'right', render: (x) => money(x) }, { title: 'Trạng thái', dataIndex: 'status', render: (x) => <StlStatus s={x} /> }]}
              />
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Giao dịch quỹ liên quan">
              <ResponsiveTable
                rowKey="id" pagination={false} dataSource={v.txns} locale={{ emptyText: 'Chưa có giao dịch quỹ' }}
                columns={[
                  { title: 'Mã giao dịch', dataIndex: 'code' }, { title: 'Quỹ', dataIndex: 'fund_code' }, { title: 'Ngày', dataIndex: 'txn_date', render: fmtDate },
                  { title: 'Loại', dataIndex: 'kind', render: (k) => meta?.fundKinds[k]?.name ?? k },
                  { title: 'Số tiền', key: 'a', align: 'right', render: (_, t) => <MoneyText v={t.direction * t.amount} /> },
                  { title: 'Trạng thái', dataIndex: 'status', render: (x) => (x === 'active' ? <StatusPill text="Hiệu lực" tone="green" /> : <StatusPill text="Đã huỷ" tone="grey" />) },
                ]}
              />
            </Card>
          </Col>
          <Col xs={24} lg={12}><AttachmentList entity="advance" id={v.id} items={v.attachments} canEdit={can('expense.create') && s !== 'cancelled'} onChange={reload} /></Col>
          <Col xs={24} lg={12}><HistoryCard items={v.history} status={ADV_STATUS} /></Col>
        </Row>
      </div>
      <FundDialog
        open={paying} title={`Thanh toán tạm ứng ${v.code} – ${money(v.total)} đ`} okText="Ghi nhận đã chi" meta={meta} withMethod onClose={() => setPaying(false)}
        onSubmit={async (x) => {
          const r = await fundAware((confirmNegative) => api.post(`/api/expense/advances/${v.id}/pay`, { pay_method: x.pay_method, fund_id: x.fund_id, paid_date: x.date, confirmNegative }));
          if (r) { message.success('Đã ghi nhận thanh toán tạm ứng.'); setPaying(false); reload(); }
        }}
      />
      <CopyModal open={copying} id={v.id} onClose={() => setCopying(false)} />
    </Page>
  );
}

function CopyModal({ open, id, onClose }: { open: boolean; id: number; onClose: () => void }) {
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [period, setPeriod] = useState<number>();
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} title="Sao chép phiếu tạm ứng" okText="Sao chép" cancelText="Huỷ" confirmLoading={busy} okButtonProps={{ disabled: !period }} onCancel={onClose} destroyOnHidden
      onOk={async () => {
        setBusy(true);
        try { const r = await api.post<{ id: number; code: string }>(`/api/expense/advances/${id}/copy`, { period_id: period }); message.success(`Đã tạo ${r.code} (nháp).`); onClose(); navigate(`/expense/advances/${r.id}`); } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
      }}
    >
      <div className="vhr-stack">
        <span className="vhr-muted">Tạo phiếu nháp mới ở kỳ được chọn với cùng người đề nghị, nội dung và các dòng chi phí. Sửa số tiền trước khi trình duyệt.</span>
        <Select placeholder="Kỳ đích" {...selectProps} value={period} onChange={setPeriod} options={periodOptions(meta, (p) => ['open', 'pending'].includes(p.status))} />
      </div>
    </Modal>
  );
}
