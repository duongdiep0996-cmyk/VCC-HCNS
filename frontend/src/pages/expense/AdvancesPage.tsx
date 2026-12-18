import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, Form, Modal, Select, type TableColumnsType } from 'antd';
import { DownloadOutlined, PlusOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { api, download } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, QuickFilters, ResponsiveTable, Toolbar, empty } from '@/components/list/ListParts';
import { fmtDate, fmtNum } from '@/utils/format';
import { ADV_STATUS, AdvStatus, companyOptions, money, periodOptions, selectProps, staffOptions, useExpenseMeta, useUrlState } from './shared';

/* BẢNG KÊ TẠM ỨNG: lọc theo kỳ, tháng, công ty, người đề nghị, trạng thái; tổng tạm ứng toàn bộ lọc + theo mã chi phí; xuất Excel. */

export interface AdvanceRow {
  id: number; code: string; status: string; period_id: number; period_name: string; company_code: string; voucher_date: string; content?: string;
  requester_name?: string; receiver_name?: string; total: number; settled: number; line_count: number;
}
interface AdvList extends Paged<AdvanceRow> { totals: { total: number; settled: number; count: number }; byCategory: { code: string; name: string; total: number }[] }

const TONE_DOT: Record<string, string> = { draft: '#9aa0ad', pending: '#fd7e14', approved: '#3b82f6', paid: '#3b82f6', settling: '#fd7e14', settled: '#2f9e44', cancelled: '#e03131' };

export default function AdvancesPage() {
  const { can } = useAuth();
  const { meta } = useExpenseMeta();
  const navigate = useNavigate();
  const url = useUrlState(20);
  const [byCat, setByCat] = useState(false);
  const f = { q: url.get('q'), period_id: url.get('period_id'), company_id: url.get('company_id'), status: url.get('status'), requester_staff_id: url.get('requester_staff_id'), year: url.get('year'), month: url.get('month') };
  const list = useQuery({
    queryKey: ['exp-advances', f, url.page, url.size],
    queryFn: () => api.get<AdvList>('/api/expense/advances', { ...f, page: url.page, size: url.size }),
    placeholderData: (p) => p,
  });
  const filterCount = ['period_id', 'company_id', 'requester_staff_id', 'year', 'month'].filter((k) => f[k as keyof typeof f]).length;
  const columns: TableColumnsType<AdvanceRow> = [
    { title: 'Mã phiếu', dataIndex: 'code', width: 150, render: (v) => <strong>{v}</strong> },
    { title: 'Kỳ', dataIndex: 'period_name', width: 190 },
    { title: 'Ngày lập', dataIndex: 'voucher_date', width: 110, render: fmtDate },
    { title: 'Người đề nghị', dataIndex: 'requester_name', width: 170, render: (v) => v || empty },
    { title: 'Người nhận tiền', dataIndex: 'receiver_name', width: 170, render: (v) => v || empty },
    { title: 'Nội dung tạm ứng', dataIndex: 'content', render: (v) => v || empty },
    { title: 'Tổng tạm ứng', dataIndex: 'total', width: 140, align: 'right', render: (v) => <strong>{money(v)}</strong> },
    { title: 'Đã hoàn ứng', dataIndex: 'settled', width: 130, align: 'right', render: (v) => money(v) },
    { title: 'Trạng thái', dataIndex: 'status', width: 140, render: (v) => <AdvStatus s={v} /> },
  ];
  const filter = (
    <Form layout="vertical">
      <Form.Item label="Kỳ"><Select {...selectProps} value={f.period_id ? +f.period_id : undefined} onChange={(v) => url.set({ period_id: v })} options={periodOptions(meta)} /></Form.Item>
      <Form.Item label="Năm / tháng">
        <div className="vhr-row-btns">
          <Select allowClear placeholder="Năm" value={f.year} onChange={(v) => url.set({ year: v })} options={[...new Set((meta?.periods ?? []).map((p) => String(p.year)))].map((y) => ({ value: y, label: y }))} style={{ width: 110 }} />
          <Select allowClear placeholder="Tháng" value={f.month} onChange={(v) => url.set({ month: v })} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }))} style={{ width: 130 }} />
        </div>
      </Form.Item>
      <Form.Item label="Công ty"><Select {...selectProps} value={f.company_id ? +f.company_id : undefined} onChange={(v) => url.set({ company_id: v })} options={companyOptions(meta)} /></Form.Item>
      <Form.Item label="Người đề nghị / nhận tiền"><Select {...selectProps} value={f.requester_staff_id ? +f.requester_staff_id : undefined} onChange={(v) => url.set({ requester_staff_id: v })} options={staffOptions(meta, true)} /></Form.Item>
    </Form>
  );
  const t = list.data?.totals;
  return (
    <Page
      title="Bảng kê tạm ứng"
      subtitle={t ? `${fmtNum(t.count)} phiếu · tổng tạm ứng ${money(t.total)} đ · đã hoàn ứng ${money(t.settled)} đ` : undefined}
      fill
      actions={
        <HeadActions
          items={[
            { key: 'cat', icon: <UnorderedListOutlined />, label: 'Tổng theo mã chi phí', onClick: () => setByCat(true) },
            { key: 'x', icon: <DownloadOutlined />, label: 'Xuất Excel', onClick: () => download('/api/expense/advances/export', f) },
            can('expense.create') && { key: 'n', primary: true, icon: <PlusOutlined />, label: 'Tạo phiếu tạm ứng', short: 'Tạo phiếu', onClick: () => navigate('/expense/advances/new') },
          ]}
        />
      }
      toolbar={
        <>
          <Toolbar keyword={f.q ?? ''} onKeyword={(v) => url.set({ q: v })} placeholder="Tìm mã phiếu, nội dung, người đề nghị" filter={filter} filterCount={filterCount} />
          <QuickFilters
            groups={[{ title: 'Trạng thái', value: f.status, onChange: (v) => url.set({ status: v }), options: Object.entries(ADV_STATUS).map(([value, label]) => ({ value, label, color: TONE_DOT[value] })) }]}
            onClear={filterCount || f.status || f.q ? () => url.set({ q: '', status: '', period_id: '', company_id: '', requester_staff_id: '', year: '', month: '' }) : undefined}
          />
        </>
      }
    >
      {list.error && <Alert type="error" showIcon title={(list.error as Error).message} style={{ marginBottom: 16 }} />}
      <DataTable<AdvanceRow>
        columns={columns} data={list.data} loading={list.isFetching && (list.isPending || list.isPlaceholderData)}
        page={url.page} size={url.size} onPageChange={url.setPage} onRowClick={(r) => navigate(`/expense/advances/${r.id}`)} emptyText="Chưa có phiếu tạm ứng"
      />
      <Modal open={byCat} title="Tổng tạm ứng theo mã chi phí (theo bộ lọc, không gồm phiếu huỷ)" footer={null} onCancel={() => setByCat(false)} width={640}>
        <ResponsiveTable
          rowKey="code" pagination={false} dataSource={[...(list.data?.byCategory ?? []), { code: '', name: 'TỔNG CỘNG', total: (list.data?.byCategory ?? []).reduce((s, x) => s + x.total, 0) }]}
          columns={[{ title: 'Mã chi phí', dataIndex: 'code' }, { title: 'Tên chi phí', dataIndex: 'name' }, { title: 'Tổng tạm ứng', dataIndex: 'total', align: 'right', render: (v) => money(v) }]}
        />
      </Modal>
    </Page>
  );
}
