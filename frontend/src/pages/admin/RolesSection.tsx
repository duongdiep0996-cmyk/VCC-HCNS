import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Col, Row, Skeleton } from 'antd';
import { SaveOutlined, UndoOutlined } from '@ant-design/icons';
import { api } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { Page } from '@/components/Page';
import { errText, type Role, type RolesData } from './common';

/** Vai trò & quyền: mỗi vai trò một thẻ, lưới ô chọn quyền, lưu riêng từng vai trò (vai trò admin luôn toàn quyền). */
export default function RolesSection() {
  const { me, reload } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  /** Quyền đang sửa (chưa lưu) theo mã vai trò. */
  const [draft, setDraft] = useState<Record<string, string[]>>({});

  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api.get<RolesData>('/api/admin/roles') });

  const save = useMutation({
    mutationFn: ({ code, permissions }: { code: string; permissions: string[] }) => api.put(`/api/admin/roles/${code}`, { permissions }),
    onSuccess: async (_r, { code }) => {
      message.success('Đã lưu quyền vai trò.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'roles'] });
      setDraft(({ [code]: _saved, ...rest }) => rest);
      if (me?.role === code) void reload();
    },
    onError: (e) => message.error(errText(e)),
  });

  const perms = Object.entries(roles.data?.permissions ?? {});

  const toggle = (role: Role, code: string, on: boolean) =>
    setDraft((d) => {
      const cur = new Set(d[role.code] ?? role.permissions);
      if (on) cur.add(code);
      else cur.delete(code);
      // Giữ thứ tự theo danh sách quyền để so sánh / gửi lên ổn định
      return { ...d, [role.code]: perms.map(([k]) => k).filter((k) => cur.has(k)) };
    });

  const isDirty = (role: Role) => {
    const d = draft[role.code];
    if (!d) return false;
    const orig = new Set(role.permissions.filter((p) => roles.data?.permissions[p]));
    return d.length !== orig.size || d.some((p) => !orig.has(p));
  };

  return (
    <Page title="Vai trò & quyền" subtitle="Quyền của từng vai trò. Quyền riêng của từng người đặt trong trang Tài khoản người dùng">
      {roles.error && <Alert type="error" showIcon title={errText(roles.error)} style={{ marginBottom: 16 }} />}
      {roles.isPending ? (
        <Card>
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {(roles.data?.roles ?? []).map((role) => {
            const admin = role.code === 'admin';
            const current = new Set(draft[role.code] ?? role.permissions);
            const dirty = isDirty(role);
            const saving = save.isPending && save.variables?.code === role.code;
            return (
              <Col span={24} key={role.code}>
                <Card
                  className="vhr-adm-role"
                  title={
                    <>
                      {role.name} <span className="vhr-muted">({role.code})</span>
                      <span className="vhr-adm-role-count">
                        {perms.filter(([k]) => current.has(k)).length}/{perms.length} quyền
                      </span>
                    </>
                  }
                  extra={
                    admin ? (
                      <span className="vhr-muted">Luôn có toàn quyền</span>
                    ) : (
                      <span style={{ display: 'inline-flex', gap: 8 }}>
                        {dirty && (
                          <Button
                            icon={<UndoOutlined />}
                            disabled={saving}
                            onClick={() => setDraft(({ [role.code]: _undo, ...rest }) => rest)}
                          >
                            Bỏ thay đổi
                          </Button>
                        )}
                        <Button
                          type="primary"
                          icon={<SaveOutlined />}
                          disabled={!dirty}
                          loading={saving}
                          onClick={() => save.mutate({ code: role.code, permissions: [...current].filter((p) => roles.data?.permissions[p]) })}
                        >
                          Lưu
                        </Button>
                      </span>
                    )
                  }
                >
                  <div className="vhr-adm-perm-grid">
                    {perms.map(([code, label]) => (
                      <label key={code} className={`vhr-adm-perm${admin ? ' disabled' : ''}`}>
                        <Checkbox
                          checked={current.has(code)}
                          disabled={admin}
                          onChange={(e) => toggle(role, code, e.target.checked)}
                        />
                        <span className="vhr-adm-perm-text">
                          <span className="vhr-adm-perm-label">{label}</span>
                          <span className="vhr-adm-perm-code">{code}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </Card>
              </Col>
            );
          })}
        </Row>
      )}
    </Page>
  );
}
