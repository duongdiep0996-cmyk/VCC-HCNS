import { useSearchParams } from 'react-router';
import { Card, Descriptions, Grid, Tabs, Tag } from 'antd';
import { useAuth } from '@/auth/useAuth';
import { Page } from '@/components/Page';
import { ChangePasswordForm } from '@/components/ChangePasswordGate';
import { initials } from '@/utils/format';

/** Tài khoản của tôi: thông tin + đổi mật khẩu (như trang Tài khoản của Cam). */
export default function AccountPage() {
  const { me, meta } = useAuth();
  const [params, setParams] = useSearchParams();
  const phone = Grid.useBreakpoint().md === false;
  const tab = params.get('tab') === 'password' ? 'password' : 'info';
  if (!me) return null;
  const perms = me.permissions.map(p => meta?.permissions?.[p] || p);
  return (
    <Page title="Tài khoản của tôi" subtitle="Thông tin đăng nhập và đổi mật khẩu">
      <Card className="vhr-account-head">
        <div className="vhr-account-id">
          <span className="vhr-account-avatar">{initials(me.full_name, me.username)}</span>
          <div style={{ minWidth: 0 }}>
            <div className="vhr-account-name">{me.full_name}</div>
            <div className="vhr-account-email">{me.username}</div>
            <div className="vhr-account-tags"><Tag color="blue">{me.roleName || me.role}</Tag></div>
          </div>
        </div>
        <Tabs
          className="vhr-account-tabs"
          activeKey={tab}
          onChange={k => setParams(k === 'password' ? { tab: 'password' } : {})}
          items={[{ key: 'info', label: 'Thông tin' }, { key: 'password', label: 'Đổi mật khẩu' }]}
        />
      </Card>
      <Card>
        {tab === 'info' ? (
          <Descriptions column={1} bordered size="middle" layout={phone ? 'vertical' : 'horizontal'} styles={{ label: { width: phone ? undefined : 200 } }}>
            <Descriptions.Item label="Họ và tên">{me.full_name}</Descriptions.Item>
            <Descriptions.Item label="Tên đăng nhập">{me.username}</Descriptions.Item>
            <Descriptions.Item label="Vai trò">{me.roleName || me.role}</Descriptions.Item>
            <Descriptions.Item label="Quyền">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{perms.map(p => <Tag key={p} style={{ marginInlineEnd: 0, maxWidth: '100%', whiteSpace: 'normal' }}>{p}</Tag>)}</div>
            </Descriptions.Item>
          </Descriptions>
        ) : (
          <ChangePasswordForm />
        )}
      </Card>
    </Page>
  );
}
