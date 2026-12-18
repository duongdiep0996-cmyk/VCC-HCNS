import { useState } from 'react';
import { Alert, App, Button, Modal, Space, Steps, Upload } from 'antd';
import { DownloadOutlined, FileExcelOutlined, InboxOutlined } from '@ant-design/icons';
import { api, download } from '@/api/client';
import { ResponsiveTable, StatusPill } from '@/components/list/ListParts';
import type { Tone } from '@/utils/format';

/*
 * Nhập Excel danh mục (mã chi phí / phòng ban / nhân sự): tải mẫu → chọn file → XEM TRƯỚC (chưa ghi) → Ghi chính thức
 * → tải file kết quả. Máy chủ: /api/expense/import/:kind/{template|preview|:batch/commit|:batch/result.xlsx}.
 */

type Kind = 'cost_categories' | 'departments' | 'staff';
interface PreviewRow { row_no: number; action: string; status: string; code: string; name?: string; messages: { level: string; text: string }[] }
interface Preview { batchId: number; summary: Record<string, number>; rows: PreviewRow[] }

const ACTION: Record<string, { text: string; tone: Tone }> = {
  new: { text: 'Tạo mới', tone: 'green' },
  update: { text: 'Cập nhật', tone: 'blue' },
  unchanged: { text: 'Không đổi', tone: 'grey' },
  dup: { text: 'Trùng mã trong file', tone: 'orange' },
  error: { text: 'Lỗi', tone: 'red' },
};

export function ImportModal({ kind, title, open, onClose, onDone }: { kind: Kind; title: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string | undefined>();
  const reset = () => { setPreview(null); setResult(null); setFilter(undefined); };
  const close = () => { reset(); onClose(); };

  const upload = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    setBusy(true);
    try { setPreview(await api.form<Preview>(`/api/expense/import/${kind}/preview`, fd)); setResult(null); } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
    return false;
  };
  const commit = async () => {
    if (!preview) return;
    setBusy(true);
    try { setResult(await api.post(`/api/expense/import/${kind}/${preview.batchId}/commit`)); onDone(); } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
  };
  const s = preview?.summary;
  const writable = (s?.new ?? 0) + (s?.update ?? 0);
  const step = result ? 2 : preview ? 1 : 0;
  return (
    <Modal open={open} title={`Nhập Excel – ${title}`} width={900} onCancel={close} destroyOnHidden
      footer={
        <Space wrap>
          {preview && <Button icon={<DownloadOutlined />} onClick={() => download(`/api/expense/import/${kind}/${preview.batchId}/result.xlsx`)}>Tải file kết quả</Button>}
          {preview && !result && <Button onClick={reset}>Chọn file khác</Button>}
          {preview && !result && <Button type="primary" loading={busy} disabled={!writable} onClick={() => void commit()}>Ghi {writable} dòng vào danh mục</Button>}
          {result && <Button type="primary" onClick={close}>Xong</Button>}
        </Space>
      }
    >
      <div className="vhr-stack">
        <Steps size="small" current={step} items={[{ title: 'Chọn file' }, { title: 'Xem trước' }, { title: 'Hoàn tất' }]} />
        {!preview && (
          <>
            <Alert type="info" showIcon title="Mã là khoá nhận diện: mã chưa có → tạo mới; mã đã có → cập nhật các ô có giá trị (ô trống giữ nguyên). Không xoá dữ liệu cũ, không tạo mã trùng." />
            <div><Button icon={<FileExcelOutlined />} onClick={() => download(`/api/expense/import/${kind}/template`)}>Tải file Excel mẫu</Button></div>
            <Upload.Dragger accept=".xlsx" showUploadList={false} beforeUpload={(f) => upload(f)} disabled={busy}>
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p>{busy ? 'Đang kiểm tra…' : 'Bấm hoặc kéo file .xlsx vào đây'}</p>
            </Upload.Dragger>
          </>
        )}
        {preview && s && (
          <>
            {result ? (
              <Alert type="success" showIcon title={`Đã tạo mới ${result.created}, cập nhật ${result.updated}, bỏ qua ${result.skipped} dòng.`} />
            ) : (
              <Alert type={s.error ? 'warning' : 'info'} showIcon title={`Chưa ghi dữ liệu. ${s.total} dòng: ${s.new} mới, ${s.update} cập nhật, ${s.unchanged} không đổi, ${s.dup} trùng mã, ${s.error} lỗi. Chỉ dòng mới / cập nhật được ghi.`} />
            )}
            <Space wrap>
              {Object.entries(ACTION).map(([k, a]) => (
                <Button key={k} size="small" type={filter === k ? 'primary' : 'default'} onClick={() => setFilter(filter === k ? undefined : k)}>{a.text}: {s[k] ?? 0}</Button>
              ))}
            </Space>
            <ResponsiveTable<PreviewRow>
              rowKey="row_no" dataSource={preview.rows.filter((r) => !filter || r.action === filter)} pagination={{ pageSize: 10 }}
              columns={[
                { title: 'Dòng', dataIndex: 'row_no', width: 70 },
                { title: 'Mã', dataIndex: 'code', width: 110 },
                { title: 'Tên', dataIndex: 'name' },
                { title: 'Kết quả', dataIndex: 'action', width: 160, render: (v) => <StatusPill text={ACTION[v]?.text ?? v} tone={ACTION[v]?.tone ?? 'grey'} /> },
                { title: 'Thông báo', key: 'm', render: (_, r) => r.messages.map((m, i) => <div key={i} className={m.level === 'error' ? 'exp-neg' : m.level === 'warning' ? 'exp-warn' : 'vhr-muted'}>{m.text}</div>) },
              ]}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
