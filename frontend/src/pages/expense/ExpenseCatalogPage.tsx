import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, App, Checkbox, Col, Form, Input, InputNumber, Modal, Result, Row, Select, Timeline, type TableColumnsType } from 'antd';
import {
  CheckCircleOutlined, CloudUploadOutlined, DownloadOutlined, EditOutlined, HistoryOutlined, LockOutlined, PlusOutlined, SendOutlined, StopOutlined, UnlockOutlined, BookOutlined, CopyOutlined,
} from '@ant-design/icons';
import { api, download } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, QuickFilters, ResponsiveTable, RowActions, StatusPill, Toolbar, empty } from '@/components/list/ListParts';
import { fmtDate, fmtDateTime, fmtNum } from '@/utils/format';
import { ImportModal } from './ImportModal';
import {
  PeriodStatus, act, companyOptions, departmentOptions, money, MoneyInput, periodOptions, selectProps, staffOptions, useExpenseMeta, useExpenseRefresh, useReasonPrompt, useUrlState, type ExpenseMeta,
} from './shared';

/*
 * DANH MỤC phân hệ chi phí (GET/POST/PATCH /api/expense/catalog/:kind): mã chi phí, nhóm chi phí, phòng ban,
 * nhân sự, quỹ tiền mặt, kỳ quản lý. Ngừng sử dụng thay cho xoá (lịch sử giữ nguyên). Mã chi phí / phòng ban /
 * nhân sự nhập – xuất Excel (ImportModal). Kỳ: trình duyệt → duyệt → khoá / mở lại (có lý do), sao chép tạm ứng.
 */

type Kind = 'cost_categories' | 'cost_groups' | 'departments' | 'staff' | 'cash_funds' | 'mgmt_periods';
type Row = Record<string, any> & { id: number }; // eslint-disable-line @typescript-eslint/no-explicit-any

interface KindCfg {
  title: string;
  noun: string;
  placeholder: string;
  importable?: boolean;
  columns: (m?: ExpenseMeta) => TableColumnsType<Row>;
  form: (m: ExpenseMeta | undefined, editing: Row | null) => ReactNode;
  defaults?: (m?: ExpenseMeta) => Record<string, unknown>;
}

const active = (r: Row) => (r.active ? <StatusPill text="Đang sử dụng" tone="green" /> : <StatusPill text="Ngừng sử dụng" tone="grey" />);
const code = (title: string, width = 120) => ({ title, dataIndex: 'code', width, render: (v: string) => <strong>{v}</strong> });

const CFG: Record<Kind, KindCfg> = {
  cost_categories: {
    title: 'Danh mục mã chi phí', noun: 'mã chi phí', placeholder: 'Tìm theo mã, tên, nhóm chi phí', importable: true,
    columns: () => [
      code('Mã chi phí'),
      { title: 'Tên chi phí', dataIndex: 'name', render: (v, r) => <>{v} {r.is_reserve ? <StatusPill text="Dự phòng" tone="orange" /> : null}</> },
      { title: 'Nhóm chi phí', dataIndex: 'group_name', width: 200, render: (v) => v || empty },
      { title: 'Đơn vị tính', dataIndex: 'unit', width: 110, render: (v) => v || empty },
      { title: 'Đã phát sinh', dataIndex: 'used', width: 120, align: 'right', render: (v) => fmtNum(v) },
      { title: 'Cập nhật', key: 'upd', width: 170, render: (_, r) => <span className="vhr-muted">{fmtDateTime(r.updated_at || r.created_at)} {r.updated_by_name || r.created_by_name || ''}</span> },
      { title: 'Trạng thái', key: 'active', width: 140, render: (_, r) => active(r) },
    ],
    form: (m, e) => (
      <Row gutter={12}>
        <Col xs={24} sm={8}><Form.Item name="code" label="Mã chi phí" rules={[{ required: true }]} extra={e?.used ? 'Đã phát sinh – không đổi mã' : undefined}><Input disabled={!!e?.used} /></Form.Item></Col>
        <Col xs={24} sm={16}><Form.Item name="name" label="Tên chi phí" rules={[{ required: true }]}><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="group_id" label="Nhóm chi phí"><Select {...selectProps} options={(m?.groups ?? []).map((g) => ({ value: g.id, label: `${g.code} – ${g.name}` }))} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="unit" label="Đơn vị tính"><Input /></Form.Item></Col>
        <Col span={24}><Form.Item name="description" label="Mô tả / diễn giải"><Input.TextArea rows={2} /></Form.Item></Col>
        <Col xs={12}><Form.Item name="is_reserve" valuePropName="checked"><Checkbox>Là mã CHI PHÍ DỰ PHÒNG</Checkbox></Form.Item></Col>
        <Col xs={12}><Form.Item name="active" valuePropName="checked"><Checkbox>Đang sử dụng</Checkbox></Form.Item></Col>
      </Row>
    ),
    defaults: () => ({ active: true }),
  },
  cost_groups: {
    title: 'Nhóm chi phí', noun: 'nhóm chi phí', placeholder: 'Tìm theo mã, tên nhóm',
    columns: () => [code('Mã nhóm'), { title: 'Tên nhóm', dataIndex: 'name' }, { title: 'Thứ tự', dataIndex: 'sort', width: 90, align: 'right' }, { title: 'Số mã chi phí', dataIndex: 'categories', width: 130, align: 'right' }, { title: 'Trạng thái', key: 'a', width: 140, render: (_, r) => active(r) }],
    form: (_m, e) => (
      <Row gutter={12}>
        <Col xs={24} sm={8}><Form.Item name="code" label="Mã nhóm" rules={[{ required: true }]}><Input disabled={!!e} /></Form.Item></Col>
        <Col xs={24} sm={16}><Form.Item name="name" label="Tên nhóm" rules={[{ required: true }]}><Input /></Form.Item></Col>
        <Col xs={12}><Form.Item name="sort" label="Thứ tự báo cáo"><InputNumber style={{ width: '100%' }} /></Form.Item></Col>
        <Col xs={12}><Form.Item name="active" label=" " valuePropName="checked"><Checkbox>Đang sử dụng</Checkbox></Form.Item></Col>
      </Row>
    ),
    defaults: () => ({ active: true, sort: 10 }),
  },
  departments: {
    title: 'Danh mục phòng ban', noun: 'phòng ban', placeholder: 'Tìm theo mã, tên phòng ban', importable: true,
    columns: () => [
      code('Mã phòng ban'),
      { title: 'Tên phòng ban', dataIndex: 'name', render: (v, r) => <>{v} {r.is_common ? <StatusPill text="Chi phí chung" tone="orange" /> : null}</> },
      { title: 'Công ty', dataIndex: 'company_code', width: 100, render: (v) => v || empty },
      { title: 'Người phụ trách', dataIndex: 'manager_name', width: 200, render: (v) => v || empty },
      { title: 'Nhân sự đang làm', dataIndex: 'staff_count', width: 150, align: 'right' },
      { title: 'Trạng thái', key: 'a', width: 140, render: (_, r) => active(r) },
    ],
    form: (m, e) => (
      <Row gutter={12}>
        <Col xs={24} sm={8}><Form.Item name="code" label="Mã phòng ban" rules={[{ required: true }]}><Input disabled={!!e} /></Form.Item></Col>
        <Col xs={24} sm={16}><Form.Item name="name" label="Tên phòng ban" rules={[{ required: true }]}><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="company_id" label="Công ty trực thuộc"><Select {...selectProps} options={companyOptions(m)} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="manager_staff_id" label="Người phụ trách"><Select {...selectProps} options={staffOptions(m)} /></Form.Item></Col>
        <Col xs={24} sm={14}><Form.Item name="is_common" valuePropName="checked" extra="Dùng cho chi phí phục vụ chung, không chia tự động khi chưa có quy tắc."><Checkbox>Là "Chi phí chung toàn công ty"</Checkbox></Form.Item></Col>
        <Col xs={24} sm={10}><Form.Item name="active" valuePropName="checked"><Checkbox>Đang hoạt động</Checkbox></Form.Item></Col>
      </Row>
    ),
    defaults: () => ({ active: true }),
  },
  staff: {
    title: 'Danh mục nhân sự', noun: 'nhân sự', placeholder: 'Tìm theo mã, họ tên, phòng ban, chức danh', importable: true,
    columns: () => [
      code('Mã nhân viên'),
      { title: 'Họ và tên', dataIndex: 'full_name' },
      { title: 'Công ty', dataIndex: 'company_code', width: 90, render: (v) => v || empty },
      { title: 'Phòng ban', dataIndex: 'department_name', width: 200, render: (v) => v || empty },
      { title: 'Chức danh', dataIndex: 'title', width: 160, render: (v) => v || empty },
      { title: 'Ngày vào làm', dataIndex: 'join_date', width: 120, render: (v) => fmtDate(v) || empty },
      { title: 'Ngày nghỉ việc', dataIndex: 'leave_date', width: 120, render: (v) => fmtDate(v) || empty },
      { title: 'Trạng thái', dataIndex: 'status', width: 140, render: (v) => (v === 'working' ? <StatusPill text="Đang làm việc" tone="green" /> : <StatusPill text="Đã nghỉ việc" tone="grey" />) },
    ],
    form: (m, e) => (
      <Row gutter={12}>
        <Col xs={24} sm={8}><Form.Item name="code" label="Mã nhân viên" rules={[{ required: true }]} extra={e ? 'Mã nhận diện – không đổi' : undefined}><Input disabled={!!e} /></Form.Item></Col>
        <Col xs={24} sm={16}><Form.Item name="full_name" label="Họ và tên" rules={[{ required: true }]}><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="company_id" label="Công ty"><Select {...selectProps} options={companyOptions(m)} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="department_id" label="Phòng ban"><Select {...selectProps} options={departmentOptions(m, e?.department_id ? [e.department_id] : [])} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="title" label="Chức danh"><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="status" label="Trạng thái làm việc"><Select options={[{ value: 'working', label: 'Đang làm việc' }, { value: 'left', label: 'Đã nghỉ việc' }]} /></Form.Item></Col>
        <Col xs={12}><Form.Item name="join_date" label="Ngày vào làm"><Input type="date" /></Form.Item></Col>
        <Col xs={12}><Form.Item name="leave_date" label="Ngày nghỉ việc"><Input type="date" /></Form.Item></Col>
        {e && (
          <>
            <Col xs={12}><Form.Item name="effective_date" label="Ngày hiệu lực đổi phòng ban / chức danh" extra="Dùng khi chuyển phòng ban – báo cáo kỳ trước giữ phòng cũ."><Input type="date" /></Form.Item></Col>
            <Col xs={12}><Form.Item name="reason" label="Lý do thay đổi"><Input /></Form.Item></Col>
          </>
        )}
      </Row>
    ),
    defaults: () => ({ status: 'working' }),
  },
  cash_funds: {
    title: 'Danh sách quỹ tiền mặt', noun: 'quỹ', placeholder: 'Tìm theo mã, tên quỹ, người phụ trách',
    columns: () => [
      code('Mã quỹ', 110),
      { title: 'Tên quỹ', dataIndex: 'name' },
      { title: 'Công ty', dataIndex: 'company_code', width: 90, render: (v) => v || empty },
      { title: 'Người phụ trách', dataIndex: 'keeper_name', width: 180, render: (v) => v || empty },
      { title: 'Số dư ban đầu', dataIndex: 'opening_balance', width: 150, align: 'right', render: (v, r) => <span title={`Ngày ${fmtDate(r.opening_date)}`}>{money(v)}</span> },
      { title: 'Số dư hiện tại', dataIndex: 'balance', width: 150, align: 'right', render: (v) => <strong className={v < 0 ? 'exp-neg' : ''}>{money(v)}</strong> },
      { title: 'Trạng thái', key: 'a', width: 140, render: (_, r) => active(r) },
    ],
    form: (m, e) => (
      <Row gutter={12}>
        <Col xs={24} sm={8}><Form.Item name="code" label="Mã quỹ" rules={[{ required: true }]}><Input disabled={!!e} /></Form.Item></Col>
        <Col xs={24} sm={16}><Form.Item name="name" label="Tên quỹ" rules={[{ required: true }]}><Input /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="company_id" label="Công ty quản lý"><Select {...selectProps} options={companyOptions(m)} /></Form.Item></Col>
        <Col xs={24} sm={12}><Form.Item name="keeper_staff_id" label="Người phụ trách"><Select {...selectProps} options={staffOptions(m)} /></Form.Item></Col>
        <Col xs={12}><Form.Item name="opening_balance" label="Số dư đầu kỳ" extra={e ? 'Đã có giao dịch thì không sửa – dùng điều chỉnh' : undefined}><MoneyInput /></Form.Item></Col>
        <Col xs={12}><Form.Item name="opening_date" label="Ngày số dư đầu kỳ" rules={[{ required: true }]}><Input type="date" /></Form.Item></Col>
        <Col span={24}><Form.Item name="active" valuePropName="checked"><Checkbox>Đang hoạt động</Checkbox></Form.Item></Col>
      </Row>
    ),
    defaults: (m) => ({ active: true, opening_balance: 0, opening_date: m?.today }),
  },
  mgmt_periods: {
    title: 'Danh mục kỳ quản lý', noun: 'kỳ', placeholder: 'Tìm theo mã, tên kỳ',
    columns: () => [
      code('Mã kỳ', 130),
      { title: 'Tên kỳ', dataIndex: 'name' },
      { title: 'Từ ngày', dataIndex: 'start_date', width: 115, render: fmtDate },
      { title: 'Đến ngày', dataIndex: 'end_date', width: 115, render: fmtDate },
      { title: 'Phiếu TU / HU', key: 'n', width: 120, align: 'right', render: (_, r) => `${r.advances} / ${r.settlements}` },
      { title: 'Người duyệt', dataIndex: 'approved_by_name', width: 160, render: (v) => v || empty },
      { title: 'Trạng thái', dataIndex: 'status', width: 130, render: (v) => <PeriodStatus s={v} /> },
    ],
    form: (_m, e) => (
      <Row gutter={12}>
        <Col xs={8}><Form.Item name="year" label="Năm" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} min={2000} max={2100} /></Form.Item></Col>
        <Col xs={8}><Form.Item name="month" label="Tháng" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} min={1} max={12} /></Form.Item></Col>
        <Col xs={8}><Form.Item name="seq" label="Kỳ số" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} min={1} max={31} /></Form.Item></Col>
        <Col xs={24} sm={10}><Form.Item name="code" label="Mã kỳ" extra={e ? undefined : 'Bỏ trống: tự đặt dạng 2026-09-K1'}><Input /></Form.Item></Col>
        <Col xs={24} sm={14}><Form.Item name="name" label="Tên kỳ" extra="Bỏ trống: Tháng 09/2026 – Kỳ 1"><Input /></Form.Item></Col>
        <Col xs={12}><Form.Item name="start_date" label="Ngày bắt đầu" rules={[{ required: true }]}><Input type="date" /></Form.Item></Col>
        <Col xs={12}><Form.Item name="end_date" label="Ngày kết thúc" rules={[{ required: true }]}><Input type="date" /></Form.Item></Col>
        <Col span={24}><Form.Item name="note" label="Ghi chú"><Input.TextArea rows={2} /></Form.Item></Col>
      </Row>
    ),
    defaults: () => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() + 1, seq: 1 }; },
  },
};

export default function ExpenseCatalogPage() {
  const { kind } = useParams();
  if (!kind || !Object.hasOwn(CFG, kind)) return <Result status="404" title="Không tìm thấy trang" />;
  return <CatalogList key={kind} kind={kind as Kind} />;
}

function CatalogList({ kind }: { kind: Kind }) {
  const cfg = CFG[kind];
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const refresh = useExpenseRefresh();
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const reason = useReasonPrompt();
  const url = useUrlState(20);
  const q = url.get('q') ?? '';
  const st = url.get('active');
  const [editing, setEditing] = useState<{ row: Row | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [historyOf, setHistoryOf] = useState<Row | null>(null);
  const [copyFrom, setCopyFrom] = useState<Row | null>(null);
  const canManage = can('expense.catalog');

  const list = useQuery({
    queryKey: ['exp-catalog', kind, q, st, url.page, url.size],
    queryFn: () => api.get<Paged<Row>>(`/api/expense/catalog/${kind}`, { q: q || undefined, active: st, page: url.page, size: url.size }),
    placeholderData: (p) => p,
  });
  const done = (msg: string) => { message.success(msg); refresh('exp-catalog'); };
  const toggle = useMutation({
    mutationFn: (r: Row) => api.patch(`/api/expense/catalog/${kind}/${r.id}`, kind === 'staff' ? { status: r.status === 'working' ? 'left' : 'working', leave_date: r.status === 'working' ? meta?.today : '' } : { active: r.active ? 0 : 1 }),
    onSuccess: () => done('Đã cập nhật trạng thái.'),
    onError: (e) => message.error((e as Error).message),
  });
  const periodAct = async (r: Row, action: string, label: string, needReason = false, extra: Record<string, unknown> = {}) => {
    let body: Record<string, unknown> = { ...extra };
    if (needReason) { const why = await reason(`${label} – ${r.name}`, { okText: label }); if (why === null) return; body = { ...body, reason: why }; }
    try {
      await api.post(`/api/expense/periods/${r.id}/${action}`, body);
      done(`${label}: ${r.name}.`);
    } catch (e) {
      const b = (e as { body?: { code?: string; issues?: { text: string }[] } }).body;
      if (b?.code === 'PERIOD_OUTSTANDING') {
        modal.confirm({
          title: 'Kỳ còn nghiệp vụ chưa xử lý xong',
          width: 560,
          content: <ul className="exp-issues">{b.issues?.map((i) => <li key={i.text}>{i.text}</li>)}</ul>,
          okText: can('expense.unlock') ? 'Vẫn khoá (ghi lý do)' : 'Đóng',
          cancelText: 'Huỷ',
          onOk: () => (can('expense.unlock') ? periodAct(r, 'lock', 'Khoá kỳ', true, { force: true }) : undefined),
        });
      } else message.error((e as Error).message);
    }
  };

  const columns: TableColumnsType<Row> = [
    ...cfg.columns(meta),
    {
      title: '', key: 'x', width: 56, fixed: 'right',
      render: (_, r) => (
        <RowActions
          items={[
            canManage ? { key: 'e', icon: <EditOutlined />, label: 'Sửa', onClick: act(() => setEditing({ row: r })) } : null,
            kind === 'staff' ? { key: 'h', icon: <HistoryOutlined />, label: 'Lịch sử phòng ban', onClick: act(() => setHistoryOf(r)) } : null,
            kind === 'cash_funds' ? { key: 'l', icon: <BookOutlined />, label: 'Sổ quỹ', onClick: act(() => navigate(`/expense/funds/${r.id}`)) } : null,
            kind === 'mgmt_periods' && r.status === 'open' && canManage ? { key: 's', icon: <SendOutlined />, label: 'Trình duyệt kỳ', onClick: act(() => void periodAct(r, 'submit', 'Trình duyệt kỳ')) } : null,
            kind === 'mgmt_periods' && r.status === 'pending' && can('expense.approve') ? { key: 'a', icon: <CheckCircleOutlined />, label: 'Duyệt kỳ', onClick: act(() => void periodAct(r, 'approve', 'Duyệt kỳ')) } : null,
            kind === 'mgmt_periods' && r.status === 'pending' && can('expense.approve') ? { key: 'r', icon: <StopOutlined />, label: 'Trả lại', onClick: act(() => void periodAct(r, 'reject', 'Trả lại kỳ', true)) } : null,
            kind === 'mgmt_periods' && r.status !== 'locked' && can('expense.approve') ? { key: 'k', icon: <LockOutlined />, label: 'Khoá kỳ', onClick: act(() => void periodAct(r, 'lock', 'Khoá kỳ')) } : null,
            kind === 'mgmt_periods' && r.status !== 'open' && can('expense.unlock') ? { key: 'u', icon: <UnlockOutlined />, label: 'Mở lại kỳ', onClick: act(() => void periodAct(r, 'reopen', 'Mở lại kỳ', true)) } : null,
            kind === 'mgmt_periods' && can('expense.create') ? { key: 'c', icon: <CopyOutlined />, label: 'Sao chép tạm ứng sang kỳ khác', onClick: act(() => setCopyFrom(r)) } : null,
            kind === 'mgmt_periods' ? { key: 'h', icon: <HistoryOutlined />, label: 'Lịch sử duyệt', onClick: act(() => setHistoryOf(r)) } : null,
            canManage && kind !== 'mgmt_periods'
              ? (kind === 'staff' ? r.status === 'working' : r.active)
                ? { key: 'off', icon: <StopOutlined />, danger: true, label: kind === 'staff' ? 'Ghi nhận nghỉ việc' : 'Ngừng sử dụng', onClick: act(() => modal.confirm({ title: `${kind === 'staff' ? 'Ghi nhận nghỉ việc' : 'Ngừng sử dụng'} ${r.code}?`, content: 'Dữ liệu lịch sử vẫn được giữ nguyên.', okText: 'Đồng ý', cancelText: 'Huỷ', okButtonProps: { danger: true }, onOk: () => toggle.mutateAsync(r).catch(() => undefined) })) }
                : { key: 'on', icon: <CheckCircleOutlined />, label: kind === 'staff' ? 'Làm việc lại' : 'Sử dụng lại', onClick: act(() => toggle.mutate(r)) }
              : null,
          ]}
        />
      ),
    },
  ];

  const isPeriod = kind === 'mgmt_periods';
  return (
    <Page
      title={cfg.title}
      subtitle={list.data ? `${fmtNum(list.data.total)} ${cfg.noun}` : undefined}
      fill
      actions={
        <HeadActions
          items={[
            cfg.importable && canManage && { key: 'imp', icon: <CloudUploadOutlined />, label: 'Nhập Excel', onClick: () => setImporting(true) },
            cfg.importable && { key: 'exp', icon: <DownloadOutlined />, label: 'Xuất Excel', onClick: () => download(`/api/expense/export/${kind}`) },
            canManage && { key: 'add', primary: true, icon: <PlusOutlined />, label: `Thêm ${cfg.noun}`, short: 'Thêm', onClick: () => setEditing({ row: null }) },
          ]}
        />
      }
      toolbar={
        <>
          <Toolbar keyword={q} onKeyword={(v) => url.set({ q: v })} placeholder={cfg.placeholder} />
          {!isPeriod && kind !== 'cost_groups' && (
            <QuickFilters
              groups={[{ title: 'Trạng thái', value: st, onChange: (v) => url.set({ active: v }), options: [{ value: '1', label: kind === 'staff' ? 'Đang làm việc' : 'Đang sử dụng', color: '#2f9e44' }, { value: '0', label: kind === 'staff' ? 'Đã nghỉ việc' : 'Ngừng sử dụng', color: '#9aa0ad' }] }]}
            />
          )}
        </>
      }
    >
      {list.error && <Alert type="error" showIcon title={(list.error as Error).message} style={{ marginBottom: 16 }} />}
      <DataTable<Row>
        columns={columns}
        data={list.data}
        loading={list.isFetching && (list.isPending || list.isPlaceholderData)}
        page={url.page}
        size={url.size}
        onPageChange={url.setPage}
        onRowClick={canManage && (!isPeriod) ? (r) => setEditing({ row: r }) : isPeriod && canManage ? (r) => (['open', 'pending'].includes(r.status) ? setEditing({ row: r }) : setHistoryOf(r)) : undefined}
        emptyText={q ? `Không có ${cfg.noun} phù hợp` : `Chưa có ${cfg.noun}`}
      />
      <EditModal kind={kind} meta={meta} editing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); done('Đã lưu.'); }} />
      {cfg.importable && <ImportModal kind={kind as 'cost_categories' | 'departments' | 'staff'} title={cfg.title} open={importing} onClose={() => setImporting(false)} onDone={() => refresh('exp-catalog')} />}
      <HistoryModal kind={kind} row={historyOf} onClose={() => setHistoryOf(null)} />
      <CopyPeriodModal meta={meta} from={copyFrom} onClose={() => setCopyFrom(null)} onDone={(n) => { setCopyFrom(null); done(`Đã sao chép ${n} phiếu tạm ứng (trạng thái Nháp).`); }} />
    </Page>
  );
}

function EditModal({ kind, meta, editing, onClose, onSaved }: { kind: Kind; meta?: ExpenseMeta; editing: { row: Row | null } | null; onClose: () => void; onSaved: () => void }) {
  const cfg = CFG[kind];
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const row = editing?.row ?? null;
  useEffect(() => {
    if (!editing) return;
    form.resetFields();
    const v: Record<string, unknown> = row ? { ...row } : { ...(cfg.defaults?.(meta) ?? {}) };
    for (const k of ['active', 'is_reserve', 'is_common']) if (k in v) v[k] = !!v[k];
    form.setFieldsValue(v);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const v = await form.validateFields();
    const body: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) body[k] = typeof x === 'boolean' ? (x ? 1 : 0) : x === undefined ? '' : x;
    if (row && kind === 'staff' && !body.effective_date) delete body.effective_date;
    if (row && body.code === row.code) delete body.code;
    setSaving(true);
    try {
      if (row) await api.patch(`/api/expense/catalog/${kind}/${row.id}`, body);
      else await api.post(`/api/expense/catalog/${kind}`, body);
      onSaved();
    } catch (e) { message.error((e as Error).message); } finally { setSaving(false); }
  };
  return (
    <Modal open={!!editing} title={`${row ? 'Sửa' : 'Thêm'} ${cfg.noun}${row ? ` ${row.code}` : ''}`} width={640} okText="Lưu" cancelText="Huỷ" confirmLoading={saving} onOk={() => void save()} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical">{cfg.form(meta, row)}</Form>
    </Modal>
  );
}

function HistoryModal({ kind, row, onClose }: { kind: Kind; row: Row | null; onClose: () => void }) {
  const url = kind === 'staff' ? `/api/expense/catalog/staff/${row?.id}/history` : `/api/expense/periods/${row?.id}/history`;
  const h = useQuery({ queryKey: ['exp-hist', kind, row?.id], queryFn: () => api.get<Row[]>(url), enabled: !!row });
  return (
    <Modal open={!!row} title={`Lịch sử – ${row?.code} ${row?.full_name ?? row?.name ?? ''}`} footer={null} onCancel={onClose} width={680} destroyOnHidden>
      {kind === 'staff' ? (
        <ResponsiveTable<Row>
          rowKey="id" loading={h.isFetching} dataSource={h.data ?? []} pagination={false}
          columns={[
            { title: 'Từ ngày', dataIndex: 'from_date', render: fmtDate },
            { title: 'Đến ngày', dataIndex: 'to_date', render: (v) => fmtDate(v) || 'nay' },
            { title: 'Công ty', dataIndex: 'company_code' },
            { title: 'Phòng ban', dataIndex: 'department_name' },
            { title: 'Chức danh', dataIndex: 'title' },
            { title: 'Lý do', dataIndex: 'reason' },
          ]}
        />
      ) : (
        <Timeline items={(h.data ?? []).map((x) => ({ children: <><strong>{x.action}</strong> {x.from_status ? `${x.from_status} → ` : ''}{x.to_status} · {x.user_name || x.username} · {fmtDateTime(x.at)}{x.note ? <div className="vhr-muted">{x.note}</div> : null}</> }))} />
      )}
    </Modal>
  );
}

function CopyPeriodModal({ meta, from, onClose, onDone }: { meta?: ExpenseMeta; from: Row | null; onClose: () => void; onDone: (n: number) => void }) {
  const [to, setTo] = useState<number>();
  const [company, setCompany] = useState<number>();
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  return (
    <Modal
      open={!!from} title={`Sao chép phiếu tạm ứng của ${from?.name}`} okText="Sao chép" cancelText="Huỷ" confirmLoading={saving} onCancel={onClose} destroyOnHidden okButtonProps={{ disabled: !to }}
      onOk={async () => {
        setSaving(true);
        try { const r = await api.post<{ created: number }>(`/api/expense/periods/${from!.id}/copy-advances`, { to_period_id: to, company_id: company }); onDone(r.created); } catch (e) { message.error((e as Error).message); } finally { setSaving(false); }
      }}
    >
      <div className="vhr-stack">
        <span className="vhr-muted">Mỗi phiếu chưa huỷ của kỳ nguồn được chép thành phiếu Nháp ở kỳ đích (bỏ dòng có mã chi phí đã ngừng sử dụng). Sửa số tiền trước khi trình duyệt.</span>
        <Select placeholder="Kỳ đích" {...selectProps} value={to} onChange={setTo} options={periodOptions(meta, (p) => p.id !== from?.id && ['open', 'pending'].includes(p.status))} />
        <Select placeholder="Chỉ công ty (bỏ trống = tất cả)" {...selectProps} value={company} onChange={setCompany} options={companyOptions(meta)} />
      </div>
    </Modal>
  );
}
