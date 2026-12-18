import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, DatePicker, Descriptions, Form, Modal, Select, type TableColumnsType } from 'antd';
import { CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '@/api/client';
import type { Paged } from '@/api/types';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, StatusPill, Toolbar, empty } from '@/components/list/ListParts';
import { DebouncedInput, errText, useListState } from './common';

interface AuditRow {
  id: number;
  user_id?: number | null;
  username?: string | null;
  action: string;
  entity?: string | null;
  entity_id?: string | null;
  detail?: string | null;
  ip?: string | null;
  at: string;
}

type AuditPage = Paged<AuditRow> & { actions: string[] };

const FILTERS = ['user', 'action', 'from', 'to'] as const;
/** Thao tác cần chú ý: tô đỏ như trang cũ. */
const DANGER = ['DENIED', 'DOC_DENIED', 'LOGIN_FAIL', 'ERROR'];

/** Thời điểm ghi nhật ký (giờ máy chủ, dạng "YYYY-MM-DD HH:mm:ss") → dd/mm/yyyy HH:mm:ss. */
const fmtAt = (v?: string | null) => {
  if (!v) return '';
  const d = dayjs(v.includes('T') ? v : v.replace(' ', 'T'));
  return d.isValid() ? d.format('DD/MM/YYYY HH:mm:ss') : v;
};
const target = (r: AuditRow) => [r.entity, r.entity_id].filter(Boolean).join(' ');

function ActionPill({ action }: { action: string }) {
  return <StatusPill text={action} tone={DANGER.includes(action) ? 'red' : 'grey'} />;
}

/** Nhật ký thao tác: phân trang ở máy chủ, lọc theo người dùng / thao tác / ngày / nội dung. */
export default function AuditSection() {
  const list = useListState({ size: 100 }, FILTERS);
  const [viewing, setViewing] = useState<AuditRow | null>(null);
  const f = list.filters;

  const audit = useQuery({
    queryKey: ['admin', 'audit', f.user, f.action, f.from, f.to, list.keyword, list.page, list.size],
    queryFn: () =>
      api.get<AuditPage>('/api/admin/audit', {
        user: f.user,
        action: f.action,
        from: f.from,
        to: f.to,
        q: list.keyword,
        page: list.page,
        size: list.size,
      }),
    placeholderData: (prev) => prev,
  });
  const loading = audit.isFetching && (audit.isPending || audit.isPlaceholderData);

  const columns: TableColumnsType<AuditRow> = [
    { title: 'Thời gian', dataIndex: 'at', width: 170, render: (v: string) => fmtAt(v) },
    { title: 'Người dùng', dataIndex: 'username', width: 140, render: (v: string | null) => v || empty },
    { title: 'Thao tác', dataIndex: 'action', width: 170, render: (v: string) => <ActionPill action={v} /> },
    { title: 'Đối tượng', key: 'entity', width: 160, render: (_, r) => target(r) || empty },
    {
      title: 'Chi tiết',
      dataIndex: 'detail',
      render: (v: string | null) =>
        v ? (
          <div className="vhr-ellipsis" style={{ maxWidth: 520 }} title={v}>
            {v}
          </div>
        ) : (
          empty
        ),
    },
    { title: 'IP', dataIndex: 'ip', width: 130, render: (v: string | null) => v || empty },
  ];

  const filter = (
    <Form layout="vertical" component="div" style={{ marginBottom: -8 }}>
      <Form.Item label="Người dùng" style={{ marginBottom: 12 }}>
        <DebouncedInput value={f.user ?? ''} placeholder="Tên đăng nhập" onChange={(v) => list.setFilter('user', v || undefined)} />
      </Form.Item>
      <Form.Item label="Thao tác" style={{ marginBottom: 12 }}>
        <Select
          allowClear
          placeholder="Tất cả"
          value={f.action}
          showSearch={{ optionFilterProp: 'label' }}
          onChange={(v?: string) => list.setFilter('action', v || undefined)}
          options={(audit.data?.actions ?? []).map((a) => ({ value: a, label: a }))}
          style={{ width: '100%' }}
        />
      </Form.Item>
      <div style={{ display: 'flex', gap: 12 }}>
        <Form.Item label="Từ ngày" style={{ flex: 1, minWidth: 0, marginBottom: 12 }}>
          <DatePicker
            format="DD/MM/YYYY"
            placeholder="Chọn ngày"
            value={f.from ? dayjs(f.from) : null}
            onChange={(d) => list.setFilter('from', d ? d.format('YYYY-MM-DD') : undefined)}
            style={{ width: '100%' }}
          />
        </Form.Item>
        <Form.Item label="Đến ngày" style={{ flex: 1, minWidth: 0, marginBottom: 12 }}>
          <DatePicker
            format="DD/MM/YYYY"
            placeholder="Chọn ngày"
            value={f.to ? dayjs(f.to) : null}
            onChange={(d) => list.setFilter('to', d ? d.format('YYYY-MM-DD') : undefined)}
            style={{ width: '100%' }}
          />
        </Form.Item>
      </div>
    </Form>
  );

  return (
    <Page
      title="Nhật ký thao tác"
      subtitle="Ai đã làm gì, lúc nào: đăng nhập, thay đổi dữ liệu, truy cập bị từ chối"
      fill
      actions={<HeadActions items={[{ key: 'reload', icon: <ReloadOutlined />, label: 'Làm mới', loading: audit.isFetching, onClick: () => void audit.refetch() }]} />}
      toolbar={
        <Toolbar
          keyword={list.keyword}
          onKeyword={list.setKeyword}
          placeholder="Tìm trong nội dung hoặc mã đối tượng"
          filter={filter}
          filterCount={list.activeFilterCount}
          right={
            list.activeFilterCount ? (
              <button type="button" className="vhr-clear-filter" onClick={list.clearFilters}>
                <CloseOutlined /> Xóa lọc
              </button>
            ) : undefined
          }
        />
      }
    >
      {audit.error && <Alert type="error" showIcon title={errText(audit.error)} style={{ marginBottom: 16 }} />}
      <DataTable<AuditRow>
        columns={columns}
        data={audit.data}
        loading={loading}
        page={list.page}
        size={list.size}
        onPageChange={list.setPage}
        onRowClick={setViewing}
        emptyText={list.activeFilterCount || list.keyword ? 'Không có bản ghi phù hợp' : 'Chưa có nhật ký'}
      />
      <Modal
        open={viewing != null}
        title="Chi tiết nhật ký"
        onCancel={() => setViewing(null)}
        footer={null}
        width={720}
        destroyOnHidden
      >
        {viewing && (
          <Descriptions column={1} size="small" bordered styles={{ label: { width: 130 } }}>
            <Descriptions.Item label="Thời gian">{fmtAt(viewing.at)}</Descriptions.Item>
            <Descriptions.Item label="Người dùng">{viewing.username || '—'}</Descriptions.Item>
            <Descriptions.Item label="Thao tác">
              <ActionPill action={viewing.action} />
            </Descriptions.Item>
            <Descriptions.Item label="Đối tượng">{target(viewing) || '—'}</Descriptions.Item>
            <Descriptions.Item label="Chi tiết">
              {viewing.detail ? <pre className="vhr-adm-detail">{viewing.detail}</pre> : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="IP">{viewing.ip || '—'}</Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </Page>
  );
}
