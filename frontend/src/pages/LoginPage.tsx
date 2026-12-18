import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Alert, Button, Form, Input } from 'antd';
import { LockOutlined, SafetyCertificateFilled, UserOutlined } from '@ant-design/icons';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { Logo, LogoMark } from '@/components/Logo';
import { AppLoader } from '@/components/AppLoader';

/** Đăng nhập (bố cục như Cam): nửa trái là mảng màu mép cong, form bên phải. */
export default function LoginPage() {
  const { me, login, notice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from = (location.state as { from?: string } | null)?.from || '/';

  if (me === undefined) return <AppLoader label="Đang mở VCCONS HCNS" />;
  if (me) return <Navigate to={from} replace />;

  const submit = async (v: { username: string; password: string }) => {
    setLoading(true);
    setError(null);
    try {
      await login(v.username.trim(), v.password);
      navigate(from, { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không kết nối được máy chủ.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="vhr-auth">
      <section className="vhr-auth-pane" aria-label="Đăng nhập">
        <div className="vhr-auth-card">
          <div className="vhr-auth-mobile-brand"><Logo size={30} /></div>
          <span className="vhr-auth-eyebrow">
            <SafetyCertificateFilled /> Dữ liệu nội bộ
          </span>
          <h2>Đăng nhập</h2>
          <p className="vhr-auth-sub">Phần mềm Hành chính – Nhân sự nội bộ VCCONS</p>
          <Form layout="vertical" requiredMark={false} onFinish={submit} size="large">
            {(error || notice) && <Alert type="error" showIcon title={error || notice} style={{ marginBottom: 18 }} />}
            <Form.Item name="username" label="Tên đăng nhập" rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}>
              <Input prefix={<UserOutlined />} placeholder="Nhập tên đăng nhập" autoComplete="username" autoCapitalize="off" spellCheck={false} autoFocus />
            </Form.Item>
            <Form.Item name="password" label="Mật khẩu" rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}>
              <Input.Password prefix={<LockOutlined />} placeholder="Nhập mật khẩu" autoComplete="current-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading} className="vhr-auth-submit">
              Đăng nhập
            </Button>
          </Form>
          <p className="vhr-auth-note">Chỉ dành cho cán bộ khối văn phòng. Mọi thao tác đều được ghi nhật ký.</p>
        </div>
      </section>

      <aside className="vhr-auth-hero" aria-hidden="true">
        <div className="vhr-auth-slice" />
        <div className="vhr-auth-hero-inner">
          <span className="vhr-auth-brand"><Logo size={34} /></span>
          <div className="vhr-auth-stage">
            <LogoMark size={116} />
          </div>
          <div className="vhr-auth-copy">
            <h1>Hành chính – nhân sự nội bộ, gọn trong một nơi</h1>
            <p>Tạm ứng, hoàn ứng, đối chiếu chi phí, quỹ tiền mặt và phân bổ phòng ban cho VCCONS và các công ty liên quan.</p>
            <div className="vhr-auth-tags">
              <span>Tạm ứng · Hoàn ứng</span>
              <span>Quỹ tiền mặt</span>
              <span>Phân bổ phòng ban</span>
              <span>Báo cáo Excel</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
