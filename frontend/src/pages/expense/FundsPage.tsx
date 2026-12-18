import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Card, Checkbox, Form, Input, Modal, Select, Skeleton, Space } from 'antd';
import { BookOutlined, DownloadOutlined, MinusCircleOutlined, PlusCircleOutlined, SwapOutlined, PrinterOutlined } from '@ant-design/icons';
import { api, download } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { ResponsiveTable, RowActions, StatusPill, empty } from '@/components/list/ListParts';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { printTable } from './print';
import { MoneyInput, MoneyText, act, fundOptions, money, periodOptions, selectProps, useExpenseMeta, useExpenseRefresh, useFundAware, useReasonPrompt, useUrlState } from './shared';

/*
 * QUỸ TIỀN MẶT: tổng hợp số dư các quỹ theo kỳ / khoảng ngày (đầu kỳ, nạp, thu, chi, chuyển, cuối kỳ), sổ quỹ chi tiết
 * có số dư luỹ kế, phiếu thu / chi / điều chỉnh nhập tay, chuyển tiền giữa quỹ, huỷ giao dịch có lý do. Số dư luôn tính
 * từ giao dịch, không lưu cứng.
 */

interface FundSum { id: number; code: string; name: string; company_code?: string; keeper_name?: string; active: number; opening: number; deposit: number; receipts: number; expenses: number; transfer_out: number; closing: number; current: number }
interface Txn { id: number; code: string; txn_date: string; kind: string; kind_name: string; description?: string; counterparty?: string; receipt: number | null; payment: number | null; balance: number | null; status: string; advance_code?: string; settlement_code?: string; counter_fund_code?: string; created_by_name?: string; created_at: string; cancel_reason?: string; advance_id?: number; settlement_id?: number }

function useRange() {
  const url = useUrlState(50);
  const period_id = url.get('period_id'), from = url.get('from'), to = url.get('to');
  return { url, q: { period_id, from: period_id ? undefined : from, to: period_id ? undefined : to } };
}

function RangeFilter({ url }: { url: ReturnType<typeof useUrlState> }) {
  const { meta } = useExpenseMeta();
  return (
    <div className="vhr-list-toolbar exp-range">
      <Select {...selectProps} placeholder="Kỳ quản lý" style={{ minWidth: 220 }} value={url.get('period_id') ? +url.get('period_id')! : undefined} onChange={(v) => url.set({ period_id: v })} options={periodOptions(meta)} />
      <span className="vhr-muted">hoặc</span>
      <Input type="date" value={url.get('from') ?? ''} disabled={!!url.get('period_id')} onChange={(e) => url.set({ from: e.target.value })} style={{ width: 160 }} aria-label="Từ ngày" />
      <Input type="date" value={url.get('to') ?? ''} disabled={!!url.get('period_id')} onChange={(e) => url.set({ to: e.target.value })} style={{ width: 160 }} aria-label="Đến ngày" />
    </div>
  );
}

export function FundsPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const { url, q } = useRange();
  const [txn, setTxn] = useState<{ dir: 1 | -1; fund?: number } | null>(null);
  const [transfer, setTransfer] = useState(false);
  const list = useQuery({ queryKey: ['exp-funds', q], queryFn: () => api.get<FundSum[]>('/api/expense/funds', q) });
  const rows = list.data ?? [];
  const total = (k: keyof FundSum) => rows.reduce((s, r) => s + (r[k] as number), 0);
  return (
    <Page
      title="Quỹ tiền mặt"
      subtitle={list.data ? `${rows.length} quỹ · tổng số dư hiện tại ${money(total('current'))} đ` : undefined}
      actions={<HeadActions items={[
        { key: 'x', icon: <DownloadOutlined />, label: 'Xuất tổng hợp số dư', onClick: () => download('/api/expense/reports/fund_balances/export', q) },
        can('fund.manage') && { key: 'tr', icon: <SwapOutlined />, label: 'Chuyển tiền giữa quỹ', onClick: () => setTransfer(true) },
        can('fund.manage') && { key: 'out', icon: <MinusCircleOutlined />, label: 'Phiếu chi', onClick: () => setTxn({ dir: -1 }) },
        can('fund.manage') && { key: 'in', primary: true, icon: <PlusCircleOutlined />, label: 'Phiếu thu / nạp quỹ', short: 'Phiếu thu', onClick: () => setTxn({ dir: 1 }) },
      ]} />}
      toolbar={<RangeFilter url={url} />}
    >
      {list.error && <Alert type="error" showIcon title={(list.error as Error).message} style={{ marginBottom: 16 }} />}
      <Card title="Tổng hợp số dư theo quỹ">
        <ResponsiveTable<FundSum>
          rowKey="id" loading={list.isFetching} pagination={false} dataSource={rows} onRow={(r) => ({ onClick: () => navigate(`/expense/funds/${r.id}?${url.params.toString()}`) })} rowClassName={() => 'vhr-row-clickable'}
          columns={[
            { title: 'Mã quỹ', dataIndex: 'code', render: (v) => <strong>{v}</strong> },
            { title: 'Tên quỹ', dataIndex: 'name', render: (v, r) => <>{v}{r.active ? null : <> <StatusPill text="Ngừng" tone="grey" /></>}</> },
            { title: 'Người phụ trách', dataIndex: 'keeper_name', render: (v) => v || empty },
            { title: 'Số dư đầu kỳ', dataIndex: 'opening', align: 'right', render: (v) => money(v) },
            { title: 'Tạm ứng / nạp quỹ', dataIndex: 'deposit', align: 'right', render: (v) => money(v) },
            { title: 'Các khoản thu', dataIndex: 'receipts', align: 'right', render: (v) => money(v) },
            { title: 'Các khoản chi', dataIndex: 'expenses', align: 'right', render: (v) => money(v) },
            { title: 'Chuyển ra', dataIndex: 'transfer_out', align: 'right', render: (v) => money(v) },
            { title: 'Số dư cuối kỳ', dataIndex: 'closing', align: 'right', render: (v) => <MoneyText v={v} strong /> },
            { title: 'Số dư hiện tại', dataIndex: 'current', align: 'right', render: (v) => <strong className={v < 0 ? 'exp-neg' : ''}>{money(v)}</strong> },
            { title: '', key: 'x', width: 56, render: (_, r) => <RowActions items={[{ key: 'l', icon: <BookOutlined />, label: 'Sổ quỹ', onClick: act(() => navigate(`/expense/funds/${r.id}`)) }]} /> },
          ]}
          summary={() => rows.length ? (
            <tr className="exp-total-row">
              <td colSpan={3}><strong>TỔNG CỘNG</strong></td>
              {(['opening', 'deposit', 'receipts', 'expenses', 'transfer_out', 'closing', 'current'] as const).map((k) => <td key={k} className="exp-r"><strong>{money(total(k))}</strong></td>)}
              <td />
            </tr>
          ) : null}
        />
        <div className="vhr-card-foot">Số dư cuối kỳ = Đầu kỳ + Tạm ứng/nạp quỹ + Các khoản thu − Các khoản chi − Chuyển ra. Chuyển tiền giữa các quỹ không làm đổi tổng tiền.</div>
      </Card>
      <TxnModal value={txn} onClose={() => setTxn(null)} />
      <TransferModal open={transfer} onClose={() => setTransfer(false)} />
    </Page>
  );
}

export function FundLedgerPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const { url, q } = useRange();
  const refresh = useExpenseRefresh();
  const reason = useReasonPrompt();
  const { message } = App.useApp();
  const [txn, setTxn] = useState<{ dir: 1 | -1; fund?: number } | null>(null);
  const cancelled = url.get('cancelled');
  const led = useQuery({ queryKey: ['exp-ledger', id, q, cancelled], queryFn: () => api.get<{ fund: { id: number; code: string; name: string }; summary: FundSum; rows: Txn[] }>(`/api/expense/funds/${id}/ledger`, { ...q, cancelled }) });
  const d = led.data;
  if (led.error) return <Page title="Sổ quỹ"><Alert type="error" showIcon title={(led.error as Error).message} /></Page>;
  if (!d) return <Page title="Sổ quỹ"><Skeleton active /></Page>;
  const s = d.summary;
  const cancel = async (t: Txn) => {
    const why = await reason(`Huỷ giao dịch ${t.code}`, { okText: 'Huỷ giao dịch', danger: true });
    if (why === null) return;
    try { await api.post(`/api/expense/funds/txns/${t.id}/cancel`, { reason: why }); message.success('Đã huỷ giao dịch.'); void led.refetch(); refresh('exp-funds'); } catch (e) { message.error((e as Error).message); }
  };
  const printRows: Record<string, unknown>[] = [{ txn_date: '', code: '', description: 'Số dư đầu kỳ', balance: s.opening, _bold: true }, ...d.rows.filter((r) => r.status === 'active').map((r) => ({ ...r })), { description: 'Cộng phát sinh / Số dư cuối kỳ', receipt: s.deposit + s.receipts, payment: s.expenses + s.transfer_out, balance: s.closing, _bold: true }];
  return (
    <Page
      title={`Sổ quỹ ${d.fund.code} – ${d.fund.name}`}
      subtitle={`Đầu kỳ ${money(s.opening)} · thu ${money(s.deposit + s.receipts)} · chi ${money(s.expenses + s.transfer_out)} · cuối kỳ ${money(s.closing)} đ`}
      actions={<HeadActions compact items={[
        { key: 'back', icon: <BookOutlined />, label: 'Tổng hợp các quỹ', onClick: () => navigate('/expense/funds') },
        { key: 'print', icon: <PrinterOutlined />, label: 'In sổ quỹ', onClick: () => printTable({ title: `SỔ QUỸ TIỀN MẶT – ${d.fund.code}`, subtitle: d.fund.name, columns: [{ key: 'txn_date', header: 'Ngày', type: 'date' }, { key: 'code', header: 'Số phiếu' }, { key: 'description', header: 'Diễn giải' }, { key: 'counterparty', header: 'Người nộp / nhận' }, { key: 'receipt', header: 'Thu', type: 'money' }, { key: 'payment', header: 'Chi', type: 'money' }, { key: 'balance', header: 'Tồn', type: 'money' }], rows: printRows, signatures: ['Thủ quỹ', 'Kế toán', 'Người duyệt'] }) },
        { key: 'x', icon: <DownloadOutlined />, label: 'Xuất Excel', onClick: () => download('/api/expense/reports/fund_ledger/export', { ...q, fund_id: id }) },
        can('fund.manage') && { key: 'out', icon: <MinusCircleOutlined />, label: 'Phiếu chi', onClick: () => setTxn({ dir: -1, fund: d.fund.id }) },
        can('fund.manage') && { key: 'in', primary: true, icon: <PlusCircleOutlined />, label: 'Phiếu thu', onClick: () => setTxn({ dir: 1, fund: d.fund.id }) },
      ]} />}
      toolbar={<><RangeFilter url={url} /><div className="exp-range"><Checkbox checked={cancelled === '1'} onChange={(e) => url.set({ cancelled: e.target.checked ? '1' : '' })}>Hiện giao dịch đã huỷ</Checkbox></div></>}
    >
      <Card>
        <ResponsiveTable<Txn>
          rowKey="id" pagination={{ pageSize: 50 }} dataSource={d.rows} rowClassName={(t) => (t.status === 'cancelled' ? 'exp-cancelled' : '')}
          columns={[
            { title: 'Ngày', dataIndex: 'txn_date', render: fmtDate },
            { title: 'Mã phiếu', dataIndex: 'code', render: (v) => <strong>{v}</strong> },
            { title: 'Loại', dataIndex: 'kind_name' },
            { title: 'Diễn giải', dataIndex: 'description', render: (v, t) => <>{v || empty}{t.cancel_reason ? <div className="exp-neg">Đã huỷ: {t.cancel_reason}</div> : null}</> },
            { title: 'Chứng từ gốc', key: 'src', render: (_, t) => (t.advance_code ? <a onClick={() => navigate(`/expense/advances/${t.advance_id}`)}>{t.advance_code}</a> : t.settlement_code ? <a onClick={() => navigate(`/expense/settlements/${t.settlement_id}`)}>{t.settlement_code}</a> : t.counter_fund_code ? `Quỹ ${t.counter_fund_code}` : empty) },
            { title: 'Người nộp / nhận', dataIndex: 'counterparty', render: (v) => v || empty },
            { title: 'Thu', dataIndex: 'receipt', align: 'right', render: (v) => (v ? money(v) : '') },
            { title: 'Chi', dataIndex: 'payment', align: 'right', render: (v) => (v ? money(v) : '') },
            { title: 'Tồn', dataIndex: 'balance', align: 'right', render: (v) => (v == null ? '' : <strong className={v < 0 ? 'exp-neg' : ''}>{money(v)}</strong>) },
            { title: 'Người lập', key: 'u', render: (_, t) => <>{t.created_by_name}<div className="vhr-muted">{fmtDateTime(t.created_at)}</div></> },
            ...(can('fund.manage') ? [{ title: '', key: 'x', width: 56, render: (_: unknown, t: Txn) => (t.status === 'active' && meta?.fundKinds[t.kind]?.manual ? <RowActions items={[{ key: 'c', danger: true, label: 'Huỷ giao dịch', onClick: act(() => void cancel(t)) }]} /> : null) }] : []),
          ]}
        />
        <div className="vhr-card-foot">Giao dịch sinh từ phiếu tạm ứng / hoàn ứng chỉ huỷ được bằng cách huỷ thanh toán hoặc mở khoá phiếu gốc.</div>
      </Card>
      <TxnModal value={txn} onClose={() => { setTxn(null); void led.refetch(); }} />
    </Page>
  );
}

function TxnModal({ value, onClose }: { value: { dir: 1 | -1; fund?: number } | null; onClose: () => void }) {
  const { meta } = useExpenseMeta();
  const refresh = useExpenseRefresh();
  const fundAware = useFundAware();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const kind = Form.useWatch('kind', form);
  const kinds = Object.entries(meta?.fundKinds ?? {}).filter(([, k]) => k.manual && k.dir === value?.dir).map(([v, k]) => ({ value: v, label: k.name }));
  const needReason = !!meta?.fundKinds[kind]?.reason;
  return (
    <Modal open={!!value} title={value?.dir === 1 ? 'Phiếu thu / nạp quỹ' : 'Phiếu chi quỹ'} okText="Ghi sổ quỹ" cancelText="Huỷ" confirmLoading={busy} onCancel={onClose} destroyOnHidden
      afterOpenChange={(o) => o && form.setFieldsValue({ fund_id: value?.fund, txn_date: meta?.today, kind: kinds[0]?.value })}
      onOk={() => form.validateFields().then(async (v) => {
        setBusy(true);
        try {
          const r = await fundAware((confirmNegative) => api.post<{ code: string }>('/api/expense/funds/txns', { ...v, confirmNegative }));
          if (r) { message.success(`Đã ghi ${r.code}.`); refresh('exp-funds', 'exp-ledger'); onClose(); }
        } finally { setBusy(false); }
      })}
    >
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item name="fund_id" label="Quỹ" rules={[{ required: true }]}><Select {...selectProps} options={fundOptions(meta)} /></Form.Item>
        <Space wrap>
          <Form.Item name="kind" label="Loại giao dịch" rules={[{ required: true }]}><Select style={{ width: 240 }} options={kinds} /></Form.Item>
          <Form.Item name="txn_date" label="Ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
        </Space>
        <Form.Item name="amount" label="Số tiền" rules={[{ required: true }]}><MoneyInput /></Form.Item>
        <Form.Item name="counterparty" label={value?.dir === 1 ? 'Người nộp tiền' : 'Người nhận tiền'}><Input /></Form.Item>
        <Form.Item name="description" label={needReason ? 'Lý do điều chỉnh (bắt buộc)' : 'Diễn giải'} rules={needReason ? [{ required: true, min: 3, message: 'Nhập lý do' }] : []}><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}

function TransferModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { meta } = useExpenseMeta();
  const refresh = useExpenseRefresh();
  const fundAware = useFundAware();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} title="Chuyển tiền giữa các quỹ" okText="Ghi chuyển quỹ" cancelText="Huỷ" confirmLoading={busy} onCancel={onClose} destroyOnHidden afterOpenChange={(o) => o && form.setFieldsValue({ txn_date: meta?.today })}
      onOk={() => form.validateFields().then(async (v) => {
        setBusy(true);
        try {
          const r = await fundAware((confirmNegative) => api.post('/api/expense/funds/transfer', { ...v, confirmNegative }));
          if (r) { message.success('Đã chuyển quỹ (một phiếu chi + một phiếu thu).'); refresh('exp-funds', 'exp-ledger'); onClose(); }
        } finally { setBusy(false); }
      })}
    >
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item name="from_fund_id" label="Từ quỹ" rules={[{ required: true }]}><Select {...selectProps} options={fundOptions(meta)} /></Form.Item>
        <Form.Item name="to_fund_id" label="Sang quỹ" rules={[{ required: true }]}><Select {...selectProps} options={fundOptions(meta)} /></Form.Item>
        <Space wrap>
          <Form.Item name="txn_date" label="Ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
          <Form.Item name="amount" label="Số tiền" rules={[{ required: true }]}><MoneyInput style={{ width: 200 }} /></Form.Item>
        </Space>
        <Form.Item name="description" label="Diễn giải"><Input /></Form.Item>
      </Form>
    </Modal>
  );
}
