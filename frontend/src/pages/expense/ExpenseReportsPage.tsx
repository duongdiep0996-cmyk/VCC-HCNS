import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Col, Form, Radio, Row, Select, Input, type TableColumnsType } from 'antd';
import { ArrowLeftOutlined, BarChartOutlined, DownloadOutlined, PrinterOutlined, SettingOutlined } from '@ant-design/icons';
import { App } from 'antd';
import { api, download } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { ResponsiveTable } from '@/components/list/ListParts';
import { BarList, ColumnChart, SERIES } from '@/components/charts/Charts';
import { fmtDate, fmtMonth } from '@/utils/format';
import { printTable } from './print';
import { companyOptions, money, periodOptions, selectProps, signed, useExpenseMeta, useExpenseRefresh, useUrlState, type ExpenseMeta } from './shared';

/*
 * BÁO CÁO CHI PHÍ (GET /api/expense/reports/:key): một trang chung dựng bảng từ `columns` máy chủ trả về, lọc theo
 * công ty / kỳ / năm / tháng / khoảng ngày / nhóm / mã chi phí / phòng ban / quỹ; xuất Excel cùng bộ lọc, in / PDF.
 * DASHBOARD CHI PHÍ dùng báo cáo "summary" (chỉ tiêu + biểu đồ theo tháng + số dư quỹ).
 */

interface RCol { key: string; header: string; width?: number; type?: 'money' | 'int' | 'date' | 'month' | 'text' }
interface ReportOut { title: string; company?: string; subtitle?: string; note?: string; columns: RCol[]; rows: Record<string, unknown>[]; needFund?: boolean; rule_name?: string; detail?: boolean;
  kpi?: Record<string, number>; months?: { month: number; advance: number; actual: number }[]; year?: number; funds?: { id: number; code: string; name: string; balance: number }[]; ref_date?: string }

const FILTERS: Record<string, string[]> = {
  summary: ['company_id', 'period_id', 'year', 'month', 'from', 'to'],
  by_category: ['company_id', 'period_id', 'year', 'month', 'from', 'to', 'group_id', 'category_id', 'pivot'],
  by_department: ['company_id', 'period_id', 'year', 'month', 'from', 'to', 'group_id', 'category_id', 'department_id'],
  by_period: ['company_id', 'year', 'month', 'group_id', 'category_id', 'group'],
  fund_ledger: ['fund_id', 'period_id', 'from', 'to'],
  fund_balances: ['period_id', 'from', 'to'],
  expense_lines: ['company_id', 'period_id', 'year', 'month', 'from', 'to', 'group_id', 'category_id', 'department_id'],
};
const ALL_KEYS = ['company_id', 'period_id', 'year', 'month', 'from', 'to', 'group_id', 'category_id', 'department_id', 'fund_id', 'pivot', 'group'];

export function ExpenseReportsIndex() {
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ['exp-reports'], queryFn: () => api.get<{ key: string; title: string }[]>('/api/expense/reports') });
  return (
    <Page title="Báo cáo chi phí" subtitle="Chọn báo cáo; mọi báo cáo lọc theo công ty / kỳ / thời gian và xuất được Excel.">
      <div className="exp-report-grid">
        {(list.data ?? []).map((r) => (
          <Card key={r.key} hoverable onClick={() => navigate(`/expense/reports/${r.key}`)}>
            <BarChartOutlined className="exp-report-icon" /> <strong>{r.title}</strong>
          </Card>
        ))}
      </div>
    </Page>
  );
}

function useReport(key: string) {
  const url = useUrlState(50);
  const q = Object.fromEntries(ALL_KEYS.filter((k) => (FILTERS[key] ?? []).includes(k)).map((k) => [k, url.get(k)]));
  const res = useQuery({ queryKey: ['exp-report', key, q], queryFn: () => api.get<ReportOut>(`/api/expense/reports/${key}`, q), placeholderData: (p) => p });
  return { url, q, res };
}

function Filters({ keyName, url, meta }: { keyName: string; url: ReturnType<typeof useUrlState>; meta?: ExpenseMeta }) {
  const allowed = FILTERS[keyName] ?? [];
  const has = (k: string) => allowed.includes(k);
  const num = (k: string) => (url.get(k) ? +url.get(k)! : undefined);
  const years = [...new Set((meta?.periods ?? []).map((p) => p.year))].sort((a, b) => b - a);
  return (
    <div className="vhr-list-toolbar exp-range exp-filters">
      {has('company_id') && <Select {...selectProps} placeholder="Công ty" style={{ minWidth: 160 }} value={num('company_id')} onChange={(v) => url.set({ company_id: v })} options={companyOptions(meta)} />}
      {has('fund_id') && <Select {...selectProps} placeholder="Chọn quỹ" style={{ minWidth: 200 }} value={num('fund_id')} onChange={(v) => url.set({ fund_id: v })} options={(meta?.funds ?? []).map((f) => ({ value: f.id, label: `${f.code} – ${f.name}` }))} />}
      {has('period_id') && <Select {...selectProps} placeholder="Kỳ" style={{ minWidth: 200 }} value={num('period_id')} onChange={(v) => url.set({ period_id: v })} options={periodOptions(meta)} />}
      {has('year') && <Select allowClear placeholder="Năm" style={{ width: 100 }} value={url.get('year')} onChange={(v) => url.set({ year: v })} options={years.map((y) => ({ value: String(y), label: String(y) }))} />}
      {has('month') && <Select allowClear placeholder="Tháng" style={{ width: 120 }} value={url.get('month')} onChange={(v) => url.set({ month: v })} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }))} />}
      {has('from') && <Input type="date" aria-label="Từ ngày" style={{ width: 150 }} value={url.get('from') ?? ''} onChange={(e) => url.set({ from: e.target.value })} />}
      {has('to') && <Input type="date" aria-label="Đến ngày" style={{ width: 150 }} value={url.get('to') ?? ''} onChange={(e) => url.set({ to: e.target.value })} />}
      {has('group_id') && <Select {...selectProps} placeholder="Nhóm chi phí" style={{ minWidth: 170 }} value={num('group_id')} onChange={(v) => url.set({ group_id: v })} options={(meta?.groups ?? []).map((g) => ({ value: g.id, label: g.name }))} />}
      {has('category_id') && <Select {...selectProps} placeholder="Mã chi phí" style={{ minWidth: 190 }} value={num('category_id')} onChange={(v) => url.set({ category_id: v })} options={(meta?.categories ?? []).map((c) => ({ value: c.id, label: `${c.code} – ${c.name}` }))} />}
      {has('department_id') && <Select {...selectProps} placeholder="Phòng ban" style={{ minWidth: 190 }} value={num('department_id')} onChange={(v) => url.set({ department_id: v })} options={(meta?.departments ?? []).map((d) => ({ value: d.id, label: `${d.code} – ${d.name}` }))} />}
      {has('pivot') && (
        <Radio.Group size="middle" optionType="button" value={url.get('pivot') ?? ''} onChange={(e) => url.set({ pivot: e.target.value })}
          options={[{ value: '', label: 'Không so sánh' }, { value: 'month', label: 'Theo tháng' }, { value: 'period', label: 'Theo kỳ' }, { value: 'year', label: 'Theo năm' }]} />
      )}
      {has('group') && (
        <Radio.Group size="middle" optionType="button" value={url.get('group') ?? ''} onChange={(e) => url.set({ group: e.target.value })} options={[{ value: '', label: 'Theo kỳ' }, { value: 'month', label: 'Theo tháng' }]} />
      )}
    </div>
  );
}

const cell = (c: RCol) => (v: unknown) => {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money') { const n = Number(v); return /chênh lệch|điều chuyển/i.test(c.header) ? signed(n) : money(n); }
  if (c.type === 'int') return Number(v).toLocaleString('vi-VN');
  if (c.type === 'date') return fmtDate(String(v));
  if (c.type === 'month') return fmtMonth(String(v));
  return String(v);
};

export function ExpenseReportPage() {
  const { key = '' } = useParams();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { url, q, res } = useReport(key);
  const d = res.data;
  const columns: TableColumnsType<Record<string, unknown>> = useMemo(
    () => (d?.columns ?? []).map((c) => ({ title: c.header, dataIndex: c.key, key: c.key, align: c.type === 'money' || c.type === 'int' ? ('right' as const) : undefined, render: cell(c) })),
    [d?.columns],
  );
  const rows = (d?.rows ?? []).map((r, i) => ({ ...r, __k: i }));
  const drill = key === 'by_department' && !url.get('department_id');
  return (
    <Page
      title={d?.title ?? 'Báo cáo chi phí'}
      subtitle={[d?.company, d?.subtitle, d?.rule_name].filter(Boolean).join(' · ')}
      actions={<HeadActions compact items={[
        { key: 'back', icon: <ArrowLeftOutlined />, label: 'Danh sách báo cáo', onClick: () => navigate('/expense/reports') },
        { key: 'print', icon: <PrinterOutlined />, label: 'In / PDF', onClick: () => d && (printTable({ title: d.title, subtitle: [d.company, d.subtitle].filter(Boolean).join(' – '), columns: d.columns.map((c) => ({ key: c.key, header: c.header, type: c.type })), rows: d.rows.map((r) => Object.fromEntries(d.columns.map((c) => [c.key, c.type === 'money' || c.type === 'int' ? r[c.key] : cell(c)(r[c.key])]).concat([['_bold', r._bold]]))), note: d.note }) || message.warning('Trình duyệt chặn cửa sổ in.')) },
        { key: 'x', primary: true, icon: <DownloadOutlined />, label: 'Xuất Excel', short: 'Excel', onClick: () => download(`/api/expense/reports/${key}/export`, q) },
      ]} />}
      toolbar={<Filters keyName={key} url={url} meta={meta} />}
    >
      {res.error && <Alert type="error" showIcon title={(res.error as Error).message} style={{ marginBottom: 16 }} />}
      {d?.needFund && <Alert type="info" showIcon title="Chọn quỹ để xem sổ quỹ." style={{ marginBottom: 16 }} />}
      {d?.note && <Alert type="info" showIcon title={d.note} style={{ marginBottom: 16 }} />}
      {key === 'by_department' && <CommonRuleNote />}
      <Card>
        <ResponsiveTable<Record<string, unknown>>
          rowKey="__k" loading={res.isFetching} dataSource={rows} columns={columns} pagination={rows.length > 100 ? { pageSize: 100 } : false}
          rowClassName={(r) => `${r._bold ? 'exp-total-row' : ''}${drill && r.department_id ? ' vhr-row-clickable' : ''}`}
          onRow={(r) => ({ onClick: () => { if (drill && r.department_id) url.set({ department_id: String(r.department_id) }); } })}
        />
        {drill && <div className="vhr-card-foot">Bấm một phòng ban để xem chi tiết các khoản chi đã phân bổ.</div>}
      </Card>
    </Page>
  );
}

function CommonRuleNote() {
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const refresh = useExpenseRefresh();
  const { message } = App.useApp();
  if (!meta) return null;
  return (
    <Alert type="info" showIcon style={{ marginBottom: 16 }}
      title={
        <Form layout="inline">
          <span>Chi phí chung toàn công ty:&nbsp;</span>
          <Select
            disabled={!can('expense.catalog') && !can('settings.manage')}
            value={meta.commonRule} style={{ minWidth: 300 }}
            options={[{ value: 'none', label: 'Để riêng dòng "Chi phí chung" (không chia)' }, { value: 'headcount', label: 'Chia theo số nhân sự đang làm của phòng' }, { value: 'direct', label: 'Chia theo tỷ lệ chi phí trực tiếp của phòng' }]}
            onChange={async (v) => { try { await api.patch('/api/expense/settings', { common_rule: v }); message.success('Đã đổi quy tắc chia chi phí chung.'); refresh('exp-report'); } catch (e) { message.error((e as Error).message); } }}
          />
          <SettingOutlined style={{ marginLeft: 8 }} />
        </Form>
      }
    />
  );
}

/* ---------------- Dashboard ---------------- */
export function ExpenseDashboardPage() {
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const { url, q, res } = useReport('summary');
  const cat = useQuery({ queryKey: ['exp-report', 'by_category', q], queryFn: () => api.get<ReportOut>('/api/expense/reports/by_category', q) });
  const dep = useQuery({ queryKey: ['exp-report', 'by_department', q], queryFn: () => api.get<ReportOut>('/api/expense/reports/by_department', q) });
  const d = res.data;
  const k = d?.kpi;
  const top = (rows: Record<string, unknown>[] | undefined, valueKey: string, label: (r: Record<string, unknown>) => string) =>
    (rows ?? []).filter((r) => !r._bold && Number(r[valueKey]) > 0).sort((a, b) => Number(b[valueKey]) - Number(a[valueKey])).slice(0, 8).map((r) => ({ label: label(r), value: Number(r[valueKey]) }));
  const tiles: [string, number | undefined, string?][] = [
    ['Tổng tạm ứng đã cấp', k?.advance], ['Chi phí thực tế (đã duyệt)', k?.actual], ['Đã phân bổ phòng ban', k?.allocated], ['Dự phòng đã sử dụng', k?.reserve_used],
    ['Còn thừa sau cân đối', k?.surplus], ['Vượt chưa được cấp bù', k?.uncovered, 'neg'], ['Còn phải thu hồi', k?.to_return], ['Còn phải chi bổ sung', k?.to_topup], ['Tổng số dư các quỹ', k?.fund_balance],
  ];
  return (
    <Page
      title="Tổng quan chi phí hành chính"
      subtitle={[d?.company, d?.subtitle].filter(Boolean).join(' · ')}
      actions={<HeadActions items={[{ key: 'x', icon: <DownloadOutlined />, label: 'Xuất báo cáo tổng hợp', onClick: () => download('/api/expense/reports/summary/export', q) }]} />}
      toolbar={<Filters keyName="summary" url={url} meta={meta} />}
    >
      {res.error && <Alert type="error" showIcon title={(res.error as Error).message} style={{ marginBottom: 16 }} />}
      <div className="vhr-stack">
        <div className="exp-kpis">
          {tiles.map(([label, v, tone]) => (
            <div key={label} className={`exp-kpi${tone && v ? ' ' + tone : ''}`}><span className="exp-kpi-label">{label}</span><span className="exp-kpi-value">{v == null ? '…' : money(v)}</span></div>
          ))}
        </div>
        <Card title={`Tạm ứng và chi thực tế theo tháng – năm ${d?.year ?? ''}`}>
          <ColumnChart categories={(d?.months ?? []).map((m) => `T${m.month}`)} series={[{ name: 'Tạm ứng', color: SERIES[0], values: (d?.months ?? []).map((m) => m.advance) }, { name: 'Chi thực tế', color: SERIES[1], values: (d?.months ?? []).map((m) => m.actual) }]} />
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={12}>
            <Card title="Chi thực tế theo mã chi phí" extra={<a onClick={() => navigate(`/expense/reports/by_category?${url.params.toString()}`)}>Xem báo cáo</a>}>
              <BarList data={top(cat.data?.rows, 'actual', (r) => `${r.code} – ${r.name}`)} />
            </Card>
          </Col>
          <Col xs={24} lg={12}>
            <Card title="Chi phí theo phòng ban" extra={<a onClick={() => navigate(`/expense/reports/by_department?${url.params.toString()}`)}>Xem báo cáo</a>}>
              <BarList color={SERIES[2]} data={top(dep.data?.rows, 'total', (r) => String(r.name))} />
            </Card>
          </Col>
          <Col span={24}>
            <Card title={`Số dư quỹ tiền mặt${d?.ref_date ? ` đến ngày ${fmtDate(d.ref_date)}` : ''}`} extra={<a onClick={() => navigate('/expense/funds')}>Quỹ tiền mặt</a>}>
              <BarList color={SERIES[3]} data={(d?.funds ?? []).map((f) => ({ label: `${f.code} – ${f.name}`, value: f.balance }))} empty="Chưa có quỹ" />
            </Card>
          </Col>
        </Row>
      </div>
    </Page>
  );
}
