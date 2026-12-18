import { useState } from 'react';
import { App, Button, Card, Popconfirm, Timeline, Upload } from 'antd';
import { DeleteOutlined, PaperClipOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '@/api/client';
import { fmtDateTime } from '@/utils/format';

/* Phần dùng chung của màn hình chi tiết phiếu: chứng từ đính kèm, lịch sử duyệt. */

export interface Attachment { id: number; file_name: string; mime?: string; size: number; uploaded_at: string; uploaded_by_name?: string }
export interface HistoryItem { id: number; action: string; from_status?: string | null; to_status?: string | null; note?: string | null; user_name?: string | null; at: string }

const ACTION_TEXT: Record<string, string> = {
  create: 'Tạo phiếu', submit: 'Trình duyệt', check: 'Kiểm tra', approve: 'Phê duyệt', reject: 'Từ chối / trả lại', unlock: 'Mở khoá',
  cancel: 'Huỷ phiếu', pay: 'Thanh toán tạm ứng', unpay: 'Huỷ thanh toán', reimburse: 'Hoàn tiền người thanh toán', close: 'Chốt quyết toán',
  reopen: 'Mở lại quyết toán', lock: 'Khoá kỳ', transfer: 'Điều chuyển chi phí', cash: 'Thu / chi chênh lệch',
};

export function AttachmentList({ entity, id, items, canEdit, onChange, title = 'Chứng từ đính kèm' }: {
  entity: string; id: number; items: Attachment[]; canEdit: boolean; onChange: () => void; title?: string;
}) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const upload = async (files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    setBusy(true);
    try { await api.form(`/api/expense/attachments/${entity}/${id}`, fd); message.success('Đã tải chứng từ lên.'); onChange(); } catch (e) { message.error((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (a: Attachment) => {
    try { await api.del(`/api/expense/attachments/${a.id}`); onChange(); } catch (e) { message.error((e as Error).message); }
  };
  return (
    <Card
      title={title}
      extra={canEdit && (
        <Upload multiple showUploadList={false} accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.docx,.doc" beforeUpload={(f, list) => { if (f === list[list.length - 1]) void upload(list as File[]); return false; }}>
          <Button icon={<UploadOutlined />} loading={busy}>Tải lên</Button>
        </Upload>
      )}
    >
      {items.length ? (
        <ul className="exp-files">
          {items.map((a) => (
            <li key={a.id}>
              <PaperClipOutlined />
              <a href={`/api/expense/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.file_name}</a>
              <span className="vhr-muted">{Math.ceil(a.size / 1024)} KB · {a.uploaded_by_name} · {fmtDateTime(a.uploaded_at)}</span>
              {canEdit && (
                <Popconfirm title="Gỡ chứng từ này?" okText="Gỡ" cancelText="Huỷ" onConfirm={() => void remove(a)}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Gỡ" />
                </Popconfirm>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="vhr-empty-text small">Chưa có chứng từ</div>
      )}
    </Card>
  );
}

export function HistoryCard({ items, status }: { items: HistoryItem[]; status: Record<string, string> }) {
  return (
    <Card title="Lịch sử xử lý">
      {items.length ? (
        <Timeline
          items={items.map((h) => ({
            children: (
              <>
                <strong>{ACTION_TEXT[h.action] ?? h.action}</strong>
                {h.to_status && h.from_status !== h.to_status ? <span className="vhr-muted"> → {status[h.to_status] ?? h.to_status}</span> : null}
                <div className="vhr-muted">{h.user_name} · {fmtDateTime(h.at)}</div>
                {h.note ? <div>{h.note}</div> : null}
              </>
            ),
          }))}
        />
      ) : (
        <div className="vhr-empty-text small">Chưa có</div>
      )}
    </Card>
  );
}
