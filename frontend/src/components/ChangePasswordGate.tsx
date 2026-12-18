import { useState } from 'react';
import { Alert, App, Button, Form, Input } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { api, ApiError } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { Logo } from './Logo';

/** Form đổi mật khẩu (dùng ở màn bắt buộc đổi lần đầu và trang Tài khoản). */
export function ChangePasswordForm({ onDone, submitText = 'Đổi mật khẩu' }: { onDone?: () => void; submitText?: string }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (v: { oldPassword: string; newPassword: string }) => {
    setLoading(true);
    setError(null);
    try {
      await api.post('/api/auth/change-password', { oldPassword: v.oldPassword, newPassword: v.newPassword });
      message.success('Đã đổi mật khẩu.');
      form.resetFields();
      onDone?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không đổi được mật khẩu.');
    } finally {
      setLoading(false);
    }
  };
  return (
    <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ maxWidth: 420 }}>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Form.Item name="oldPassword" label="Mật khẩu hiện tại" rules={[{ required: true, message: 'Nhập mật khẩu hiện tại' }]}>
        <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
      </Form.Item>
      <Form.Item
        name="newPassword"
        label="Mật khẩu mới"
        extra="Tối thiểu 8 ký tự, có cả chữ và số."
        rules={[
          { required: true, message: 'Nhập mật khẩu mới' },
          { min: 8, message: 'Mật khẩu tối thiểu 8 ký tự' },
          { pattern: /^(?=.*[A-Za-z])(?=.*\d).+$/, message: 'Mật khẩu phải có cả chữ và số' },
        ]}
      >
        <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
      </Form.Item>
      <Form.Item
        name="again"
        label="Nhập lại mật khẩu mới"
        dependencies={['newPassword']}
        rules={[
          { required: true, message: 'Nhập lại mật khẩu mới' },
          ({ getFieldValue }) => ({
            validator: (_, v) => (!v || v === getFieldValue('newPassword') ? Promise.resolve() : Promise.reject(new Error('Mật khẩu nhập lại không khớp'))),
          }),
        ]}
      >
        <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={loading}>{submitText}</Button>
    </Form>
  );
}

/** Lần đăng nhập đầu: bắt buộc đổi mật khẩu trước khi dùng. */
export function ChangePasswordGate() {
  const { reload, logout } = useAuth();
  return (
    <div className="vhr-gate">
      <div className="vhr-gate-card">
        <Logo size={30} />
        <h2>Đổi mật khẩu lần đầu</h2>
        <Alert type="warning" showIcon title="Vì lý do bảo mật, bạn cần đổi mật khẩu trước khi sử dụng." style={{ marginBottom: 20 }} />
        <ChangePasswordForm onDone={() => void reload()} submitText="Đổi mật khẩu và tiếp tục" />
        <Button type="link" style={{ paddingInline: 0, marginTop: 12 }} onClick={() => void logout()}>Đăng xuất</Button>
      </div>
    </div>
  );
}
