import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Checkbox, Col, Form, Input, Modal, Result, Row, type TableColumnsType } from 'antd';
import { CheckCircleOutlined, EditOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons';
import { api } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, RowActions, StatusPill, Toolbar, empty } from '@/components/list/ListParts';
import { fmtNum } from '@/utils/format';

/*
 * DANH MỤC CÔNG TY (dùng chung cho mọi phân hệ: phiếu chi phí, phòng ban, nhân sự văn phòng, quỹ...).
 * Danh sách phân trang + tìm kiếm phía máy chủ (GET /api/catalog/companies?q&page&size), thêm / sửa, bật / tắt hoạt động.
 * Đường dẫn /catalog/:table để sau này thêm danh mục dùng chung khác.
 */

interface CompanyRow {
  id: number;
  code: string;
  name: string;
  short_name?: string | null;
  tax_code?: string | null;
  address?: string | null;
  representative?: string | null;
  rep_title?: string | null;
  active: number;
}

const FIELDS = ['code', 'name', 'short_name', 'tax_code', 'address', 'representative', 'rep_title', 'active'] as const;

/** Trang, cỡ trang, từ khóa lưu trên URL (như useListState của Cam) để F5 / quay lại vẫn giữ nguyên. */
function useListParams(defaultSize: number) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const size = Number(params.get('size')) || defaultSize;
  const q = params.get('q') ?? '';
  const update = useCallback(
    /** Không truyền page = về trang 1. */
    (patch: Record<string, string | number | undefined>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!('page' in patch)) next.delete('page');
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === '') next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const setKeyword = useCallback((value: string) => update({ q: value }), [update]);
  const setPage = useCallback((p: number, s: number) => update({ page: p, size: s }), [update]);
  return { page, size, q, setKeyword, setPage };
}

/** Thao tác trong menu ⋮: chặn sự kiện lan tới dòng (bấm dòng = mở form sửa). */
const act =
  (fn: () => void) =>
  ({ domEvent }: { domEvent: { stopPropagation: () => void } }) => {
    domEvent.stopPropagation();
    fn();
  };

export default function CatalogsPage() {
  const { table } = useParams();
  if (table !== 'companies') return <Result status="404" title="Không tìm thấy trang" />;
  return <CompanyList />;
}

function CompanyList() {
  const { can, reloadMeta } = useAuth();
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const list = useListParams(20);
  const [editing, setEditing] = useState<{ row: CompanyRow | null } | null>(null);
  const canManage = can('catalog.manage');

  const rows = useQuery({
    queryKey: ['catalog', 'companies', list.q, list.page, list.size],
    queryFn: () => api.get<Paged<CompanyRow>>('/api/catalog/companies', { q: list.q || undefined, page: list.page, size: list.size }),
    placeholderData: (prev) => prev,
  });
  const loading = rows.isFetching && (rows.isPending || rows.isPlaceholderData);

  // Danh mục đổi thì tải lại meta để các ô chọn công ty ở trang khác cập nhật
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['catalog', 'companies'] });
    void queryClient.invalidateQueries({ queryKey: ['expense-meta'] });
    reloadMeta().catch(() => undefined);
  };

  const toggle = useMutation({
    mutationFn: (r: CompanyRow) => api.patch(`/api/catalog/companies/${r.id}`, { active: r.active ? 0 : 1 }),
    onSuccess: (_d, r) => {
      message.success(r.active ? `Đã ngừng hoạt động công ty ${r.code}.` : `Đã kích hoạt lại công ty ${r.code}.`);
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });

  const askDeactivate = (r: CompanyRow) =>
    modal.confirm({
      title: `Ngừng hoạt động công ty ${r.code}?`,
      content: 'Phiếu đã lập vẫn giữ nguyên; công ty không còn hiện khi lập phiếu mới. Có thể kích hoạt lại bất cứ lúc nào.',
      okText: 'Ngừng hoạt động',
      okButtonProps: { danger: true },
      cancelText: 'Huỷ',
      onOk: () => toggle.mutateAsync(r).catch(() => undefined),
    });

  const columns: TableColumnsType<CompanyRow> = [
    { title: 'Mã công ty', dataIndex: 'code', width: 120, render: (v: string) => <strong>{v}</strong> },
    { title: 'Tên công ty', dataIndex: 'name', render: (v: string) => v || empty },
    { title: 'Tên viết tắt', dataIndex: 'short_name', width: 150, render: (v?: string | null) => v || empty },
    { title: 'MST', dataIndex: 'tax_code', width: 140, render: (v?: string | null) => v || empty },
    { title: 'Địa chỉ', dataIndex: 'address', width: 280, render: (v?: string | null) => v || empty },
    {
      title: 'Trạng thái',
      key: 'active',
      width: 130,
      render: (_, r) => (r.active ? <StatusPill text="Hoạt động" tone="green" /> : <StatusPill text="Ngừng" tone="grey" />),
    },
    {
      title: '',
      key: 'actions',
      width: 56,
      fixed: 'right',
      render: (_, r) =>
        canManage ? (
          <RowActions
            items={[
              { key: 'edit', icon: <EditOutlined />, label: 'Sửa', onClick: act(() => setEditing({ row: r })) },
              r.active
                ? { key: 'off', icon: <StopOutlined />, label: 'Ngừng hoạt động', danger: true, onClick: act(() => askDeactivate(r)) }
                : { key: 'on', icon: <CheckCircleOutlined />, label: 'Kích hoạt lại', onClick: act(() => toggle.mutate(r)) },
            ]}
          />
        ) : null,
    },
  ];

  return (
    <Page
      title="Danh mục công ty"
      subtitle={rows.data ? `${fmtNum(rows.data.total)} công ty` : undefined}
      fill
      actions={
        <HeadActions
          items={[canManage && { key: 'add', primary: true, icon: <PlusOutlined />, label: 'Thêm công ty', short: 'Thêm', onClick: () => setEditing({ row: null }) }]}
        />
      }
      toolbar={<Toolbar keyword={list.q} onKeyword={list.setKeyword} placeholder="Tìm theo mã, tên, MST công ty" />}
    >
      {rows.error && <Alert type="error" showIcon title={(rows.error as Error).message} style={{ marginBottom: 16 }} />}
      <DataTable<CompanyRow>
        columns={columns}
        data={rows.data}
        loading={loading}
        page={list.page}
        size={list.size}
        onPageChange={list.setPage}
        onRowClick={canManage ? (r) => setEditing({ row: r }) : undefined}
        emptyText={list.q ? 'Không có công ty phù hợp' : 'Chưa có công ty nào'}
      />
      <CompanyFormModal editing={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </Page>
  );
}

/* ---------------- Form thêm / sửa ---------------- */

type FormValues = Record<(typeof FIELDS)[number], unknown>;

function CompanyFormModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: { row: CompanyRow | null } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  // Giữ bản ghi đang sửa trong lúc hộp thoại đóng dần (editing đã về null) để tiêu đề / ô mã không nháy sang "Thêm"
  const [last, setLast] = useState(editing);
  if (editing && editing !== last) setLast(editing);
  const row = (editing ?? last)?.row ?? null;

  useEffect(() => {
    if (!editing) return;
    form.resetFields();
    const src = (editing.row ?? {}) as Record<string, unknown>;
    form.setFieldsValue(Object.fromEntries(FIELDS.map((f) => [f, f === 'active' ? (editing.row ? !!src.active : true) : (src[f] ?? undefined)])) as FormValues);
  }, [editing, form]);

  const save = useMutation({
    mutationFn: (values: FormValues) => {
      // Ô bỏ trống gửi '' (thêm mới: máy chủ bỏ qua; sửa: máy chủ ghi NULL). Mã không sửa được sau khi tạo.
      const body: Record<string, unknown> = {};
      for (const f of FIELDS) {
        if (f === 'code' && row) continue;
        const v = values[f];
        body[f] = f === 'active' ? (v ? 1 : 0) : typeof v === 'string' ? v.trim() : (v ?? '');
      }
      return row ? api.patch(`/api/catalog/companies/${row.id}`, body) : api.post('/api/catalog/companies', body);
    },
    onSuccess: () => {
      message.success('Đã lưu.');
      onClose();
      onSaved();
    },
    onError: (e) => message.error((e as Error).message),
  });

  const text = (name: (typeof FIELDS)[number], title: string, extra?: { required?: string; disabled?: boolean }) => (
    <Form.Item name={name} label={title} rules={extra?.required ? [{ required: true, whitespace: true, message: extra.required }] : undefined}>
      <Input disabled={extra?.disabled} />
    </Form.Item>
  );

  return (
    <Modal
      open={editing != null}
      title={row ? `Sửa công ty ${row.code}` : 'Thêm công ty'}
      width={760}
      okText="Lưu"
      cancelText="Huỷ"
      onCancel={onClose}
      onOk={() => form.submit()}
      okButtonProps={{ loading: save.isPending }}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
        <Row gutter={16}>
          <Col xs={24} md={12}>{text('code', 'Mã công ty', row ? { disabled: true } : { required: 'Vui lòng nhập mã công ty' })}</Col>
          <Col xs={24} md={12}>{text('tax_code', 'Mã số thuế')}</Col>
          <Col span={24}>{text('name', 'Tên công ty (đúng tên pháp lý)', { required: 'Vui lòng nhập tên công ty' })}</Col>
          <Col xs={24} md={12}>{text('short_name', 'Tên viết tắt')}</Col>
          <Col xs={24} md={12}>{text('address', 'Địa chỉ trụ sở')}</Col>
          <Col xs={24} md={12}>{text('representative', 'Người đại diện theo pháp luật')}</Col>
          <Col xs={24} md={12}>{text('rep_title', 'Chức danh người đại diện')}</Col>
        </Row>
        <Form.Item name="active" valuePropName="checked" style={{ marginBottom: 0 }}>
          <Checkbox>Đang hoạt động</Checkbox>
        </Form.Item>
      </Form>
    </Modal>
  );
}
