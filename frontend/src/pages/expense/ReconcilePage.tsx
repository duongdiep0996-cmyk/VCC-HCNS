import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Card, Checkbox, Col, Descriptions, Form, Input, Modal, Row, Select, Skeleton, type TableColumnsType } from 'antd';
import { DownloadOutlined, LockOutlined, RollbackOutlined, SwapOutlined, ThunderboltOutlined, UnlockOutlined, DollarOutlined, FileTextOutlined } from '@ant-design/icons';
import { ApiError, api, download } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, QuickFilters, ResponsiveTable, RowActions, StatusPill, Toolbar, empty } from '@/components/list/ListParts';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { HistoryCard, type HistoryItem } from './DocParts';
import {
  ADV_STATUS, AdvStatus, FundDialog, MoneyInput, MoneyText, RECON_STATE, ReconState, StlStatus, act, companyOptions, money, periodOptions, selectProps, signed, useExpenseMeta,
  useExpenseRefresh, useFundAware, useReasonPrompt, useUrlState,
} from './shared';

/*
 * ĐỐI CHIẾU & CÂN ĐỐI theo phiếu tạm ứng: Tạm ứng – Chi thực tế – Chênh lệch – Điều chuyển – Chênh lệch cuối theo
 * từng mã; đề xuất bù trừ (mã thường trước, dự phòng sau), điều chuyển thủ công (có lý do), huỷ điều chuyển, chốt /
 * mở lại quyết toán; dòng tiền với người nhận tạm ứng (thu hồi tiền thừa / chi bổ sung qua quỹ).
 */

interface RecRow { id: number; code: string; period_name: string; company_code: string; receiver_name?: string; status: string; content?: string; advance: number; actual: number; diff: number; transfer: number; reserve_used: number; surplus: number; shortage: number; state: string; cash_balance: number; pending_settlements: number }

export function ReconcileListPage() {
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const url = useUrlState(20);
  const f = { q: url.get('q'), period_id: url.get('period_id'), company_id: url.get('company_id'), status: url.get('status') };
  const state = url.get('state');
  const list = useQuery({ queryKey: ['exp-reconcile', f], queryFn: () => api.get<{ rows: RecRow[]; total: number }>('/api/expense/reconcile', f), placeholderData: (p) => p });
  const all = (list.data?.rows ?? []).filter((r) => !state || r.state === state);
  const paged: Paged<RecRow> = { rows: all.slice((url.page - 1) * url.size, url.page * url.size), total: all.length, page: url.page, size: url.size, totalPages: Math.ceil(all.length / url.size) };
  const columns: TableColumnsType<RecRow> = [
    { title: 'Mã phiếu tạm ứng', dataIndex: 'code', width: 160, render: (v) => <strong>{v}</strong> },
    { title: 'Kỳ', dataIndex: 'period_name', width: 180 },
    { title: 'Người nhận tạm ứng', dataIndex: 'receiver_name', width: 170, render: (v) => v || empty },
    { title: 'Tạm ứng', dataIndex: 'advance', width: 130, align: 'right', render: (v) => money(v) },
    { title: 'Chi thực tế', dataIndex: 'actual', width: 130, align: 'right', render: (v) => money(v) },
    { title: 'Chênh lệch', dataIndex: 'diff', width: 120, align: 'right', render: (v) => <MoneyText v={v} sign /> },
    { title: 'Đã điều chuyển', dataIndex: 'transfer', width: 130, align: 'right', render: (v) => money(v) },
    { title: 'Dự phòng đã dùng', dataIndex: 'reserve_used', width: 140, align: 'right', render: (v) => money(v) },
    { title: 'Vượt chưa bù', dataIndex: 'shortage', width: 125, align: 'right', render: (v) => (v ? <span className="exp-neg">{money(v)}</span> : '0') },
    { title: 'Tiền phải thu hồi (+) / chi thêm (−)', dataIndex: 'cash_balance', width: 200, align: 'right', render: (v) => <MoneyText v={v} sign /> },
    { title: 'Cân đối', dataIndex: 'state', width: 130, render: (v, r) => <>{<ReconState s={v} />}{r.pending_settlements ? <div className="exp-warn">{r.pending_settlements} phiếu HU chờ duyệt</div> : null}</> },
    { title: 'Trạng thái', dataIndex: 'status', width: 140, render: (v) => <AdvStatus s={v} /> },
  ];
  return (
    <Page
      title="Đối chiếu & cân đối tạm ứng"
      subtitle={list.data ? `${all.length} phiếu tạm ứng đã thanh toán` : undefined}
      fill
      toolbar={
        <>
          <Toolbar keyword={f.q ?? ''} onKeyword={(v) => url.set({ q: v })} placeholder="Tìm mã phiếu, nội dung, người nhận" filterCount={['period_id', 'company_id'].filter((k) => f[k as keyof typeof f]).length}
            filter={
              <Form layout="vertical">
                <Form.Item label="Kỳ"><Select {...selectProps} value={f.period_id ? +f.period_id : undefined} onChange={(v) => url.set({ period_id: v })} options={periodOptions(meta)} /></Form.Item>
                <Form.Item label="Công ty"><Select {...selectProps} value={f.company_id ? +f.company_id : undefined} onChange={(v) => url.set({ company_id: v })} options={companyOptions(meta)} /></Form.Item>
              </Form>
            }
          />
          <QuickFilters groups={[
            { title: 'Trạng thái', value: f.status, onChange: (v) => url.set({ status: v }), options: ['paid', 'settling', 'settled'].map((s) => ({ value: s, label: ADV_STATUS[s], color: s === 'settled' ? '#2f9e44' : s === 'settling' ? '#fd7e14' : '#3b82f6' })) },
            { title: 'Cân đối', value: state, onChange: (v) => url.set({ state: v }), options: Object.entries(RECON_STATE).map(([value, x]) => ({ value, label: x.text, color: x.tone === 'green' ? '#2f9e44' : x.tone === 'red' ? '#e03131' : x.tone === 'orange' ? '#fd7e14' : '#3b82f6' })) },
          ]} />
        </>
      }
    >
      {list.error && <Alert type="error" showIcon title={(list.error as Error).message} style={{ marginBottom: 16 }} />}
      <DataTable<RecRow> columns={columns} data={paged} loading={list.isFetching && list.isPending} page={url.page} size={url.size} onPageChange={url.setPage} onRowClick={(r) => navigate(`/expense/reconcile/${r.id}`)} emptyText="Chưa có phiếu tạm ứng đã thanh toán" />
    </Page>
  );
}

/* ---------------- Chi tiết đối chiếu ---------------- */
interface CRow { category_id: number; code: string; name: string; is_reserve: number; advance: number; actual: number; actual_approved: number; transfer_in: number; transfer_out: number; budget: number; diff: number; net_transfer: number; final: number; surplus: number; shortage: number }
interface Transfer { id: number; from_category_id: number; to_category_id: number; from_code: string; to_code: string; amount: number; source: string; reason: string; auto: number; status: string; created_at: string; created_by_name?: string; cancel_reason?: string }
interface RecDetail {
  advance: { id: number; code: string; status: string; period_id: number; content?: string; total: number; receiver_staff_id?: number };
  rows: CRow[]; totals: { advance: number; actual: number; actual_approved: number; transfer: number; reserve_used: number; surplus: number; shortage: number; diff: number };
  transfers: Transfer[]; settlements: { id: number; code: string; status: string; settle_date: string; total: number }[]; state: string;
  suggestions: { from_category_id: number; to_category_id: number; amount: number; source: string }[]; closed: { id: number; closed_at: string } | null;
  cash: { paid: number; spent_from_advance: number; returned: number; topup: number; balance: number; to_return: number; to_topup: number }; pending_settlements: number;
  history: HistoryItem[]; reconciliations: { id: number; status: string; closed_at: string; closed_by_name?: string; reopen_reason?: string; total_actual: number; surplus: number; uncovered: number }[];
}

export function ReconcileDetailPage() {
  const { advanceId } = useParams();
  const id = Number(advanceId);
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const refresh = useExpenseRefresh();
  const { message, modal } = App.useApp();
  const reason = useReasonPrompt();
  const fundAware = useFundAware();
  const [transferOpen, setTransferOpen] = useState<{ to?: number } | null>(null);
  const [cashType, setCashType] = useState<'return' | 'topup' | null>(null);
  const q = useQuery({ queryKey: ['exp-rec', id], queryFn: () => api.get<RecDetail>(`/api/expense/reconcile/${id}`) });
  const x = q.data;
  const reload = () => { void q.refetch(); refresh('exp-reconcile', 'exp-adv', 'exp-advances'); };
  if (q.error) return <Page title="Đối chiếu tạm ứng"><Alert type="error" showIcon title={(q.error as Error).message} /></Page>;
  if (!x) return <Page title="Đối chiếu tạm ứng"><Skeleton active /></Page>;
  const a = x.advance;
  const open = a.status === 'settling' || a.status === 'paid';
  const canCheck = can('expense.check') && open;
  const nameOf = (cid: number) => x.rows.find((r) => r.category_id === cid)?.code ?? cid;

  const auto = async () => {
    const lines = x.suggestions.map((s) => `${nameOf(s.from_category_id)} → ${nameOf(s.to_category_id)}: ${money(s.amount)} đ${s.source === 'reserve' ? ' (dự phòng)' : ''}`);
    const why = await reason('Cân đối tự động', { okText: 'Ghi điều chuyển', optional: true, content: <ul className="exp-issues">{lines.map((l) => <li key={l}>{l}</li>)}</ul> });
    if (why === null) return;
    try { await api.post(`/api/expense/reconcile/${id}/auto`, { reason: why }); message.success('Đã cân đối theo đề xuất.'); reload(); } catch (e) { message.error((e as Error).message); }
  };
  const closeRec = () =>
    modal.confirm({
      title: `Chốt quyết toán tạm ứng ${a.code}?`,
      content: (
        <div className="vhr-stack">
          <span>Phiếu chuyển sang "Đã hoàn ứng"; kết quả đối chiếu được lưu lại. Sau khi chốt mới thu hồi tiền thừa / chi bổ sung.</span>
          {x.totals.shortage > 0 && <Alert type="warning" showIcon title={`Còn ${money(x.totals.shortage)} đ chi vượt chưa được cấp bù.`} />}
        </div>
      ),
      okText: 'Chốt quyết toán', cancelText: 'Huỷ',
      onOk: async () => { try { await api.post(`/api/expense/reconcile/${id}/close`, {}); message.success('Đã chốt quyết toán.'); reload(); } catch (e) { message.error((e as Error).message); } },
    });
  const reopen = async () => {
    const why = await reason(`Mở lại quyết toán ${a.code}`, { okText: 'Mở lại' });
    if (why === null) return;
    try { await api.post(`/api/expense/reconcile/${id}/reopen`, { reason: why }); message.success('Đã mở lại quyết toán.'); reload(); } catch (e) { message.error((e as Error).message); }
  };
  const cancelTransfer = async (t: Transfer) => {
    const why = await reason(`Huỷ điều chuyển ${t.from_code} → ${t.to_code} (${money(t.amount)} đ)`, { okText: 'Huỷ điều chuyển', danger: true });
    if (why === null) return;
    try { await api.post(`/api/expense/reconcile/transfers/${t.id}/cancel`, { reason: why }); reload(); } catch (e) { message.error((e as Error).message); }
  };

  const cols: TableColumnsType<CRow> = [
    { title: 'Mã chi phí', dataIndex: 'code', render: (c, r) => <><strong>{c}</strong> {r.is_reserve ? <StatusPill text="Dự phòng" tone="orange" /> : null}</> },
    { title: 'Tên chi phí', dataIndex: 'name' },
    { title: 'Tạm ứng ban đầu', dataIndex: 'advance', align: 'right', render: (v) => money(v) },
    { title: 'Chi thực tế', dataIndex: 'actual', align: 'right', render: (v, r) => <>{money(v)}{r.actual !== r.actual_approved ? <div className="exp-warn">duyệt {money(r.actual_approved)}</div> : null}</> },
    { title: 'Chênh lệch tăng / giảm', dataIndex: 'diff', align: 'right', render: (v) => <MoneyText v={v} sign /> },
    { title: 'Điều chuyển / bù trừ', dataIndex: 'net_transfer', align: 'right', render: (v) => (v ? signed(v) : '0') },
    { title: 'Chênh lệch cuối', dataIndex: 'final', align: 'right', render: (v) => <MoneyText v={v} sign strong /> },
    { title: 'Tình trạng', key: 's', render: (_, r) => (r.shortage ? <StatusPill text="Còn thiếu" tone="red" /> : r.surplus ? <StatusPill text="Còn dư" tone="blue" /> : <StatusPill text="Khớp" tone="green" />) },
    ...(canCheck ? [{ title: '', key: 'x', width: 56, render: (_: unknown, r: CRow) => (r.shortage ? <RowActions items={[{ key: 't', icon: <SwapOutlined />, label: 'Điều chuyển bù', onClick: act(() => setTransferOpen({ to: r.category_id })) }]} /> : null) }] : []),
  ];
  const T = x.totals;
  return (
    <Page
      title={<>Đối chiếu tạm ứng {a.code} <AdvStatus s={a.status} /> <ReconState s={x.state} /></>}
      subtitle={a.content}
      actions={
        <HeadActions
          compact
          items={[
            { key: 'adv', icon: <FileTextOutlined />, label: 'Mở phiếu tạm ứng', onClick: () => navigate(`/expense/advances/${a.id}`) },
            { key: 'x', icon: <DownloadOutlined />, label: 'Xuất Excel', onClick: () => download(`/api/expense/reconcile/${id}/export`) },
            canCheck && { key: 't', icon: <SwapOutlined />, label: 'Điều chuyển thủ công', onClick: () => setTransferOpen({}) },
            canCheck && x.suggestions.length > 0 && { key: 'auto', icon: <ThunderboltOutlined />, label: 'Cân đối tự động', onClick: () => void auto() },
            a.status === 'settled' && can('expense.unlock') && { key: 'reopen', icon: <UnlockOutlined />, label: 'Mở lại quyết toán', onClick: () => void reopen() },
            a.status === 'settled' && x.cash.to_return > 0 && can('fund.manage') && { key: 'ret', primary: true, icon: <RollbackOutlined />, label: `Thu hồi ${money(x.cash.to_return)} đ`, short: 'Thu hồi', onClick: () => setCashType('return') },
            a.status === 'settled' && x.cash.to_topup > 0 && can('fund.manage') && { key: 'top', primary: true, icon: <DollarOutlined />, label: `Chi bổ sung ${money(x.cash.to_topup)} đ`, short: 'Chi bổ sung', onClick: () => setCashType('topup') },
            a.status === 'settling' && can('expense.check') && { key: 'close', primary: true, icon: <LockOutlined />, label: 'Chốt quyết toán', short: 'Chốt', onClick: closeRec },
          ]}
        />
      }
    >
      <div className="vhr-stack">
        {x.pending_settlements > 0 && <Alert type="warning" showIcon title={`Có ${x.pending_settlements} phiếu hoàn ứng chưa duyệt – số chi thực tế đã gồm các phiếu này; duyệt hoặc huỷ trước khi chốt.`} />}
        {x.state === 'uncovered' && <Alert type="error" showIcon title={`Chi vượt ${money(T.shortage)} đ nhưng không còn mã chi phí / dự phòng dư để bù – cần phê duyệt bổ sung.`} />}
        <div className="exp-kpis">
          <Kpi label="Tổng tạm ứng" v={T.advance} />
          <Kpi label="Tổng chi thực tế" v={T.actual} />
          <Kpi label="Chênh lệch" v={T.diff} sign />
          <Kpi label="Đã điều chuyển" v={T.transfer} />
          <Kpi label="Dự phòng đã sử dụng" v={T.reserve_used} />
          <Kpi label="Còn thừa" v={T.surplus} />
          <Kpi label="Vượt chưa được cấp bù" v={T.shortage} tone={T.shortage ? 'neg' : undefined} />
        </div>
        <Card title="Bảng đối chiếu theo mã chi phí" extra={<span className="vhr-muted">Chênh lệch: + vượt / − còn dư</span>}>
          <ResponsiveTable<CRow> rowKey="category_id" pagination={false} dataSource={x.rows} columns={cols}
            summary={() => (
              <tr className="exp-total-row">
                <td colSpan={2}><strong>TỔNG CỘNG</strong></td>
                <td className="exp-r">{money(T.advance)}</td><td className="exp-r">{money(T.actual)}</td><td className="exp-r">{signed(T.diff)}</td><td className="exp-r">0</td>
                <td className="exp-r"><strong>{signed(T.shortage - T.surplus)}</strong></td><td colSpan={canCheck ? 2 : 1} />
              </tr>
            )}
          />
        </Card>
        {x.suggestions.length > 0 && open && (
          <Alert type="info" showIcon title="Đề xuất cân đối (mã thường trước, dự phòng sau)"
            description={<ul className="exp-issues">{x.suggestions.map((s, i) => <li key={i}>{nameOf(s.from_category_id)} → {nameOf(s.to_category_id)}: {money(s.amount)} đ{s.source === 'reserve' ? ' (từ dự phòng)' : ''}</li>)}</ul>}
          />
        )}
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <Card title="Dòng tiền với người nhận tạm ứng">
              <Descriptions size="small" column={1} items={[
                { label: 'Đã xuất tạm ứng', children: <MoneyText v={x.cash.paid} /> },
                { label: 'Đã chi từ tiền tạm ứng', children: <MoneyText v={x.cash.spent_from_advance} /> },
                { label: 'Đã thu hồi', children: <MoneyText v={x.cash.returned} /> },
                { label: 'Đã chi bổ sung', children: <MoneyText v={x.cash.topup} /> },
                { label: x.cash.balance >= 0 ? 'Người nhận còn phải hoàn trả' : 'Công ty còn phải chi bổ sung', children: <MoneyText v={Math.abs(x.cash.balance)} strong /> },
              ]} />
              <div className="vhr-card-foot">Chi từ quỹ / chuyển khoản trực tiếp không đi qua tiền tạm ứng nên không làm thay đổi số người nhận phải hoàn trả.</div>
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Phiếu hoàn ứng">
              <ResponsiveTable rowKey="id" pagination={false} dataSource={x.settlements} locale={{ emptyText: 'Chưa có' }} onRow={(r) => ({ onClick: () => navigate(`/expense/settlements/${r.id}`) })} rowClassName={() => 'vhr-row-clickable'}
                columns={[{ title: 'Mã phiếu', dataIndex: 'code' }, { title: 'Ngày', dataIndex: 'settle_date', render: fmtDate }, { title: 'Số tiền', dataIndex: 'total', align: 'right', render: (v) => money(v) }, { title: 'Trạng thái', dataIndex: 'status', render: (v) => <StlStatus s={v} /> }]} />
            </Card>
          </Col>
          <Col span={24}>
            <Card title="Lịch sử điều chuyển / bù trừ">
              <ResponsiveTable<Transfer> rowKey="id" pagination={false} dataSource={x.transfers} locale={{ emptyText: 'Chưa có điều chuyển' }}
                rowClassName={(t) => (t.status === 'cancelled' ? 'exp-cancelled' : '')}
                columns={[
                  { title: 'Từ mã (còn dư)', dataIndex: 'from_code', render: (v, t) => <>{v} {t.source === 'reserve' ? <StatusPill text="Dự phòng" tone="orange" /> : null}</> },
                  { title: 'Sang mã (thiếu)', dataIndex: 'to_code' },
                  { title: 'Số tiền', dataIndex: 'amount', align: 'right', render: (v) => money(v) },
                  { title: 'Lý do', dataIndex: 'reason', render: (v, t) => <>{v}{t.auto ? <span className="vhr-muted"> (tự động)</span> : null}{t.cancel_reason ? <div className="exp-neg">Đã huỷ: {t.cancel_reason}</div> : null}</> },
                  { title: 'Người thực hiện', key: 'u', render: (_, t) => <>{t.created_by_name}<div className="vhr-muted">{fmtDateTime(t.created_at)}</div></> },
                  { title: 'Trạng thái', dataIndex: 'status', render: (v) => (v === 'active' ? <StatusPill text="Hiệu lực" tone="green" /> : <StatusPill text="Đã huỷ" tone="grey" />) },
                  ...(canCheck ? [{ title: '', key: 'x', width: 56, render: (_: unknown, t: Transfer) => (t.status === 'active' ? <RowActions items={[{ key: 'c', danger: true, label: 'Huỷ điều chuyển', onClick: act(() => void cancelTransfer(t)) }]} /> : null) }] : []),
                ]}
              />
            </Card>
          </Col>
          <Col xs={24} lg={12}><HistoryCard items={x.history} status={ADV_STATUS} /></Col>
          <Col xs={24} lg={12}>
            <Card title="Các lần chốt quyết toán">
              <ResponsiveTable rowKey="id" pagination={false} dataSource={x.reconciliations} locale={{ emptyText: 'Chưa chốt' }} columns={[
                { title: 'Ngày chốt', dataIndex: 'closed_at', render: fmtDateTime }, { title: 'Người chốt', dataIndex: 'closed_by_name' },
                { title: 'Chi thực tế', dataIndex: 'total_actual', align: 'right', render: (v) => money(v) },
                { title: 'Trạng thái', dataIndex: 'status', render: (v, r) => (v === 'closed' ? <StatusPill text="Đang hiệu lực" tone="green" /> : <StatusPill text="Đã mở lại" tone="grey" title={r.reopen_reason} />) },
              ]} />
            </Card>
          </Col>
        </Row>
      </div>
      <TransferModal open={!!transferOpen} defaultTo={transferOpen?.to} rows={x.rows} advanceId={id} onClose={() => setTransferOpen(null)} onDone={() => { setTransferOpen(null); reload(); }} />
      <FundDialog
        open={!!cashType} meta={meta} okText={cashType === 'return' ? 'Ghi phiếu thu' : 'Ghi phiếu chi'} amountLabel="Số tiền"
        title={cashType === 'return' ? `Thu hồi tiền tạm ứng thừa – ${a.code}` : `Chi bổ sung cho người nhận tạm ứng – ${a.code}`}
        defaultAmount={cashType === 'return' ? x.cash.to_return : x.cash.to_topup} maxAmount={cashType === 'return' ? x.cash.to_return : x.cash.to_topup}
        onClose={() => setCashType(null)}
        onSubmit={async (v) => {
          const r = await fundAware((confirmNegative) => api.post(`/api/expense/reconcile/${id}/cash`, { type: cashType, fund_id: v.fund_id, txn_date: v.date, amount: v.amount, confirmNegative }));
          if (r) { message.success('Đã ghi sổ quỹ.'); setCashType(null); reload(); }
        }}
      />
    </Page>
  );
}

function Kpi({ label, v, sign, tone }: { label: string; v: number; sign?: boolean; tone?: 'neg' }) {
  return (
    <div className={`exp-kpi${tone ? ' ' + tone : ''}`}>
      <span className="exp-kpi-label">{label}</span>
      <span className="exp-kpi-value">{sign ? signed(v) : money(v)}</span>
    </div>
  );
}

function TransferModal({ open, defaultTo, rows, advanceId, onClose, onDone }: { open: boolean; defaultTo?: number; rows: CRow[]; advanceId: number; onClose: () => void; onDone: () => void }) {
  const [form] = Form.useForm();
  const { message, modal } = App.useApp();
  const [busy, setBusy] = useState(false);
  const from = Form.useWatch('from_category_id', form);
  const to = Form.useWatch('to_category_id', form);
  const src = rows.find((r) => r.category_id === from);
  const dst = rows.find((r) => r.category_id === to);
  const submit = async (allowReserveFirst = false) => {
    const v = await form.validateFields();
    setBusy(true);
    try { await api.post(`/api/expense/reconcile/${advanceId}/transfers`, { ...v, allowReserveFirst }); message.success('Đã ghi điều chuyển.'); onDone(); }
    catch (e) {
      if (e instanceof ApiError && (e.body as { code?: string })?.code === 'PRIORITY') {
        modal.confirm({ title: 'Chưa dùng hết phần dư của mã thường', content: `${e.message} Vẫn dùng dự phòng trước?`, okText: 'Vẫn dùng dự phòng', cancelText: 'Huỷ', onOk: () => submit(true) });
      } else message.error((e as Error).message);
    } finally { setBusy(false); }
  };
  return (
    <Modal open={open} title="Điều chuyển chi phí (bù trừ)" okText="Ghi điều chuyển" cancelText="Huỷ" confirmLoading={busy} onOk={() => void submit()} onCancel={onClose} destroyOnHidden afterOpenChange={(o) => o && form.setFieldsValue({ to_category_id: defaultTo })}>
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item name="from_category_id" label="Chuyển từ mã còn dư" rules={[{ required: true }]}>
          <Select options={rows.filter((r) => r.surplus > 0).map((r) => ({ value: r.category_id, label: `${r.code} – ${r.name}${r.is_reserve ? ' (dự phòng)' : ''} – dư ${money(r.surplus)} đ` }))} />
        </Form.Item>
        <Form.Item name="to_category_id" label="Sang mã còn thiếu" rules={[{ required: true }]}>
          <Select options={rows.filter((r) => r.shortage > 0).map((r) => ({ value: r.category_id, label: `${r.code} – ${r.name} – thiếu ${money(r.shortage)} đ` }))} />
        </Form.Item>
        <Form.Item name="amount" label="Số tiền" rules={[{ required: true }]} extra={src && dst ? `Tối đa ${money(Math.min(src.surplus, dst.shortage))} đ` : undefined}>
          <MoneyInput max={src && dst ? Math.min(src.surplus, dst.shortage) : undefined} />
        </Form.Item>
        <Form.Item name="reason" label="Lý do điều chuyển" rules={[{ required: true, min: 3, message: 'Nhập lý do' }]}><Input.TextArea rows={2} /></Form.Item>
        <Checkbox checked disabled>Chỉ thay đổi cân đối chi phí – không phát sinh dòng tiền, không đổi tổng tạm ứng / chi thực tế</Checkbox>
      </Form>
    </Modal>
  );
}
