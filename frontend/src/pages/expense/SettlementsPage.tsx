import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, Form, Select, type TableColumnsType } from 'antd';
import { DownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { api, download } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, QuickFilters, Toolbar, empty } from '@/components/list/ListParts';
import { fmtDate, fmtNum } from '@/utils/format';
import { STL_STATUS, StlStatus, companyOptions, money, periodOptions, selectProps, staffOptions, useExpenseMeta, useUrlState } from './shared';

/* BẢNG KÊ HOÀN ỨNG: phiếu chi thực tế (gắn hoặc không gắn tạm ứng), lọc kỳ / công ty / người thanh toán / trạng thái. */

interface StlRow { id: number; code: string; status: string; period_name: string; company_code: string; settle_date: string; payer_name?: string; advance_code?: string; content?: string; total: number; line_count: number; attachment_count: number }
interface StlList extends Paged<StlRow> { totals: { total: number; approved: number; count: number } }
const DOT: Record<string, string> = { draft: '#9aa0ad', pending: '#fd7e14', approved: '#2f9e44', cancelled: '#e03131' };

export default function SettlementsPage() {
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const url = useUrlState(20);
  const f = { q: url.get('q'), period_id: url.get('period_id'), company_id: url.get('company_id'), status: url.get('status'), payer_staff_id: url.get('payer_staff_id'), no_advance: url.get('no_advance') };
  const list = useQuery({ queryKey: ['exp-settlements', f, url.page, url.size], queryFn: () => api.get<StlList>('/api/expense/settlements', { ...f, page: url.page, size: url.size }), placeholderData: (p) => p });
  const filterCount = ['period_id', 'company_id', 'payer_staff_id'].filter((k) => f[k as keyof typeof f]).length;
  const columns: TableColumnsType<StlRow> = [
    { title: 'Mã phiếu', dataIndex: 'code', width: 150, render: (v) => <strong>{v}</strong> },
    { title: 'Phiếu tạm ứng', dataIndex: 'advance_code', width: 150, render: (v) => v || <span className="vhr-muted">Không qua tạm ứng</span> },
    { title: 'Kỳ', dataIndex: 'period_name', width: 190 },
    { title: 'Ngày hoàn ứng', dataIndex: 'settle_date', width: 125, render: fmtDate },
    { title: 'Người thanh toán', dataIndex: 'payer_name', width: 170, render: (v) => v || empty },
    { title: 'Nội dung', dataIndex: 'content', render: (v) => v || empty },
    { title: 'Số dòng', dataIndex: 'line_count', width: 90, align: 'right' },
    { title: 'Chứng từ', dataIndex: 'attachment_count', width: 100, align: 'right', render: (v) => (v ? v : <span className="exp-warn">0</span>) },
    { title: 'Chi thực tế', dataIndex: 'total', width: 140, align: 'right', render: (v) => <strong>{money(v)}</strong> },
    { title: 'Trạng thái', dataIndex: 'status', width: 130, render: (v) => <StlStatus s={v} /> },
  ];
  const t = list.data?.totals;
  return (
    <Page
      title="Bảng kê hoàn ứng"
      subtitle={t ? `${fmtNum(t.count)} phiếu · chi thực tế ${money(t.total)} đ · đã duyệt ${money(t.approved)} đ` : undefined}
      fill
      actions={<HeadActions items={[
        { key: 'x', icon: <DownloadOutlined />, label: 'Xuất Excel', onClick: () => download('/api/expense/settlements/export', f) },
        can('expense.create') && { key: 'n', primary: true, icon: <PlusOutlined />, label: 'Tạo phiếu hoàn ứng', short: 'Tạo phiếu', onClick: () => navigate('/expense/settlements/new') },
      ]} />}
      toolbar={
        <>
          <Toolbar keyword={f.q ?? ''} onKeyword={(v) => url.set({ q: v })} placeholder="Tìm mã phiếu, phiếu tạm ứng, nội dung, người thanh toán" filterCount={filterCount}
            filter={
              <Form layout="vertical">
                <Form.Item label="Kỳ"><Select {...selectProps} value={f.period_id ? +f.period_id : undefined} onChange={(v) => url.set({ period_id: v })} options={periodOptions(meta)} /></Form.Item>
                <Form.Item label="Công ty"><Select {...selectProps} value={f.company_id ? +f.company_id : undefined} onChange={(v) => url.set({ company_id: v })} options={companyOptions(meta)} /></Form.Item>
                <Form.Item label="Người thanh toán"><Select {...selectProps} value={f.payer_staff_id ? +f.payer_staff_id : undefined} onChange={(v) => url.set({ payer_staff_id: v })} options={staffOptions(meta, true)} /></Form.Item>
              </Form>
            }
          />
          <QuickFilters
            groups={[
              { title: 'Trạng thái', value: f.status, onChange: (v) => url.set({ status: v }), options: Object.entries(STL_STATUS).map(([value, label]) => ({ value, label, color: DOT[value] })) },
              { title: 'Loại', value: f.no_advance, onChange: (v) => url.set({ no_advance: v }), options: [{ value: '1', label: 'Không qua tạm ứng', color: '#3b82f6' }] },
            ]}
            onClear={filterCount || f.status || f.q || f.no_advance ? () => url.set({ q: '', status: '', period_id: '', company_id: '', payer_staff_id: '', no_advance: '' }) : undefined}
          />
        </>
      }
    >
      {list.error && <Alert type="error" showIcon title={(list.error as Error).message} style={{ marginBottom: 16 }} />}
      <DataTable<StlRow> columns={columns} data={list.data} loading={list.isFetching && (list.isPending || list.isPlaceholderData)} page={url.page} size={url.size} onPageChange={url.setPage} onRowClick={(r) => navigate(`/expense/settlements/${r.id}`)} emptyText="Chưa có phiếu hoàn ứng" />
    </Page>
  );
}
