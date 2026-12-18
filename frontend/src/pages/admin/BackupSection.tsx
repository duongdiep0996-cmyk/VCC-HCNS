import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, type TableColumnsType } from 'antd';
import { CloudUploadOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '@/api/client';
import type { Paged } from '@/api/types';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, StatusPill, empty } from '@/components/list/ListParts';
import { fmtDateTime } from '@/utils/format';
import { errText, useListState } from './common';

interface Backup {
  name: string;
  created?: string | null;
  files?: number | null;
  dbSize: number;
}

const NO_FILTERS = [] as const;

/** Tên bản sao lưu là "<thời điểm>-<nhãn>" (server/lib/backup.js): auto = theo lịch, manual = bấm "Sao lưu ngay". */
function BackupKind({ name }: { name: string }) {
  const label = name.split('-').pop();
  if (label === 'manual') return <StatusPill text="Thủ công" tone="blue" />;
  if (label === 'auto') return <StatusPill text="Tự động" tone="grey" />;
  return empty;
}

/** Sao lưu dữ liệu: danh sách bản sao lưu (phân trang ở máy chủ) và nút sao lưu ngay. */
export default function BackupSection() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const list = useListState({ size: 20 }, NO_FILTERS);

  const backups = useQuery({
    queryKey: ['admin', 'backups', list.page, list.size],
    queryFn: () => api.get<Paged<Backup>>('/api/admin/backups', { page: list.page, size: list.size }),
    placeholderData: (prev) => prev,
  });

  const run = useMutation({
    mutationFn: () => api.post('/api/admin/backups'),
    onSuccess: () => {
      message.success('Đã sao lưu.');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'backups'] });
    },
    onError: (e) => message.error(errText(e)),
  });

  const columns: TableColumnsType<Backup> = [
    { title: 'Bản sao lưu', dataIndex: 'name', render: (v: string) => <span className="vhr-adm-mono">{v}</span> },
    { title: 'Loại', key: 'kind', width: 120, render: (_, b) => <BackupKind name={b.name} /> },
    { title: 'Thời điểm', dataIndex: 'created', width: 170, render: (v: string | null) => (v ? fmtDateTime(v) : empty) },
    { title: 'Số file tài liệu', dataIndex: 'files', width: 140, align: 'right', render: (v: number | null) => v ?? empty },
    {
      title: 'Dung lượng CSDL',
      dataIndex: 'dbSize',
      width: 150,
      align: 'right',
      render: (v: number) => `${((v || 0) / 1048576).toFixed(1)} MB`,
    },
  ];

  return (
    <Page
      title="Sao lưu"
      subtitle="Sao lưu dữ liệu: CSDL và tài liệu, đã mã hoá"
      fill
      actions={
        <HeadActions
          items={[
            { key: 'reload', icon: <ReloadOutlined />, label: 'Làm mới', loading: backups.isFetching, onClick: () => void backups.refetch() },
            { key: 'run', primary: true, icon: <CloudUploadOutlined />, label: 'Sao lưu ngay', loading: run.isPending, onClick: () => run.mutate() },
          ]}
        />
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        title={
          <>
            Hệ thống tự động sao lưu mỗi ngày (cấu hình giờ trong file <code>.env</code>, mặc định 2 giờ sáng), giữ 30 ngày. Bản
            sao lưu gồm CSDL (đã mã hoá) và toàn bộ tài liệu (đã mã hoá).
          </>
        }
      />
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        title={
          <>
            Khoá giải mã (MASTER_KEY hoặc file <code>data/.secret-key</code>) phải được cất giữ riêng ở nơi an toàn. Nên chép thư
            mục sao lưu sang ổ đĩa / máy khác định kỳ. Khôi phục: xem hướng dẫn "Khôi phục dữ liệu" trong tài liệu.
          </>
        }
      />
      {backups.error && <Alert type="error" showIcon title={errText(backups.error)} style={{ marginBottom: 16 }} />}
      <DataTable<Backup>
        rowKey="name"
        columns={columns}
        data={backups.data}
        loading={backups.isFetching && (backups.isPending || backups.isPlaceholderData)}
        page={list.page}
        size={list.size}
        onPageChange={list.setPage}
        emptyText="Chưa có bản sao lưu"
      />
    </Page>
  );
}
