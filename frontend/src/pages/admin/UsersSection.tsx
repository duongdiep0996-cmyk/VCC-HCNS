import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Col,
  Collapse,
  Drawer,
  Form,
  Input,
  Row,
  Select,
  Tag,
  Tooltip,
  type TableColumnsType,
} from 'antd';
import { EditOutlined, LockOutlined, PlusOutlined, UnlockOutlined, UserAddOutlined } from '@ant-design/icons';
import { api } from '@/api/client';
import type { Paged } from '@/api/types';
import { useAuth } from '@/auth/useAuth';
import { HeadActions, Page } from '@/components/Page';
import { DataTable, RowActions, StatusPill, Toolbar, empty } from '@/components/list/ListParts';
import { fmtDateTime } from '@/utils/format';
import {
  errText,
  isLocked,
  useListState,
  usePhone,
  type AdminUser,
  type RolesData,
} from './common';

const NO_FILTERS = [] as const;
const MAX_TAGS = 3;

type Override = 'allow' | 'deny';

/** Danh sách tag gọn trong ô bảng: tối đa 3 tag, còn lại gom vào "+N" có tooltip. */
function TagList({ items }: { items: { key: string; text: string; color?: string; title?: string }[] }) {
  const shown = items.slice(0, MAX_TAGS);
  const rest = items.slice(MAX_TAGS);
  return (
    <span className="vhr-adm-tags">
      {shown.map((t) => (
        <Tag key={t.key} color={t.color} title={t.title}>
          {t.text}
        </Tag>
      ))}
      {rest.length > 0 && (
        <Tooltip title={rest.map((t) => t.text).join(', ')}>
          <Tag>+{rest.length}</Tag>
        </Tooltip>
      )}
    </span>
  );
}

function UserStatus({ u }: { u: AdminUser }) {
  return (
    <span className="vhr-adm-pills">
      {u.active ? <StatusPill text="Hoạt động" tone="green" /> : <StatusPill text="Đã khoá" tone="red" />}
      {isLocked(u) && <StatusPill text="Tạm khoá" tone="orange" title="Nhập sai mật khẩu nhiều lần" />}
      {!!u.must_change_password && <StatusPill text="Chờ đổi MK" tone="blue" />}
    </span>
  );
}

/** Tài khoản người dùng: danh sách (phân trang + tìm kiếm ở máy chủ), thêm / sửa trong ngăn kéo. */
export default function UsersSection() {
  const { me, meta, reload } = useAuth();
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const list = useListState({ size: 20 }, NO_FILTERS);
  /** null: đóng; { user: null }: thêm mới. */
  const [target, setTarget] = useState<{ user: AdminUser | null } | null>(null);

  const users = useQuery({
    queryKey: ['admin', 'users', list.keyword, list.page, list.size],
    queryFn: () => api.get<Paged<AdminUser>>('/api/admin/users', { q: list.keyword, page: list.page, size: list.size }),
    placeholderData: (prev) => prev,
  });
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api.get<RolesData>('/api/admin/roles') });
  const permLabels = roles.data?.permissions ?? meta?.permissions ?? {};

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });

  const quick = useMutation({
    mutationFn: ({ u, body }: { u: AdminUser; body: Record<string, unknown>; done: string }) =>
      api.patch(`/api/admin/users/${u.id}`, body),
    onSuccess: (_r, v) => {
      message.success(v.done);
      refresh();
    },
    onError: (e) => message.error(errText(e)),
  });

  const askLock = (u: AdminUser) =>
    modal.confirm({
      title: `Khoá tài khoản ${u.username}?`,
      content: 'Người dùng bị đăng xuất ngay và không đăng nhập được cho tới khi mở lại.',
      okText: 'Khoá',
      okButtonProps: { danger: true },
      cancelText: 'Huỷ',
      onOk: () => quick.mutateAsync({ u, body: { active: 0 }, done: 'Đã khoá tài khoản.' }),
    });

  const columns: TableColumnsType<AdminUser> = [
    { title: 'Tên đăng nhập', dataIndex: 'username', width: 150, render: (v: string) => <strong>{v}</strong> },
    { title: 'Họ tên', dataIndex: 'full_name', width: 200 },
    { title: 'Vai trò', dataIndex: 'role_name', width: 170, render: (v: string | null, u) => v || u.role_code },
    {
      title: 'Quyền riêng',
      key: 'overrides',
      width: 180,
      render: (_, u) =>
        u.overrides.length ? (
          <TagList
            items={u.overrides.map((o) => ({
              key: o.permission,
              text: `${o.allow ? '+' : '−'}${o.permission}`,
              color: o.allow ? 'green' : 'red',
              title: `${o.allow ? 'Cấp thêm' : 'Thu hồi'}: ${permLabels[o.permission] ?? o.permission}`,
            }))}
          />
        ) : (
          empty
        ),
    },
    { title: 'Trạng thái', key: 'status', width: 150, render: (_, u) => <UserStatus u={u} /> },
    {
      title: 'Đăng nhập gần nhất',
      dataIndex: 'last_login_at',
      width: 160,
      render: (v: string | null) => (v ? fmtDateTime(v) : empty),
    },
    {
      title: '',
      key: 'actions',
      width: 56,
      fixed: 'right',
      render: (_, u) => {
        const self = u.id === me?.id;
        return (
          <RowActions
            items={[
              { key: 'edit', icon: <EditOutlined />, label: 'Sửa', onClick: () => setTarget({ user: u }) },
              ...(isLocked(u)
                ? [
                    {
                      key: 'unlock',
                      icon: <UnlockOutlined />,
                      label: 'Mở khoá đăng nhập',
                      onClick: () => quick.mutate({ u, body: { unlock: true }, done: 'Đã mở khoá đăng nhập.' }),
                    },
                  ]
                : []),
              ...(self
                ? []
                : u.active
                  ? [{ key: 'lock', icon: <LockOutlined />, label: 'Khoá tài khoản', danger: true, onClick: () => askLock(u) }]
                  : [
                      {
                        key: 'activate',
                        icon: <UnlockOutlined />,
                        label: 'Mở lại tài khoản',
                        onClick: () => quick.mutate({ u, body: { active: 1 }, done: 'Đã mở lại tài khoản.' }),
                      },
                    ]),
            ]}
          />
        );
      },
    },
  ];

  return (
    <Page
      title="Tài khoản người dùng"
      subtitle="Tài khoản đăng nhập, vai trò, phạm vi dự án và quyền riêng của từng người"
      fill
      actions={<HeadActions items={[{ key: 'add', primary: true, icon: <PlusOutlined />, label: 'Thêm tài khoản', short: 'Thêm', onClick: () => setTarget({ user: null }) }]} />}
      toolbar={<Toolbar keyword={list.keyword} onKeyword={list.setKeyword} placeholder="Tìm theo tên đăng nhập hoặc họ tên" />}
    >
      {users.error && <Alert type="error" showIcon title={errText(users.error)} style={{ marginBottom: 16 }} />}
      <DataTable<AdminUser>
        columns={columns}
        data={users.data}
        loading={users.isFetching && (users.isPending || users.isPlaceholderData)}
        page={list.page}
        size={list.size}
        onPageChange={list.setPage}
        onRowClick={(u) => setTarget({ user: u })}
        emptyText={list.keyword ? 'Không có tài khoản phù hợp' : 'Chưa có tài khoản'}
      />
      <UserDrawer
        target={target}
        roles={roles.data}
        permLabels={permLabels}
        onClose={() => setTarget(null)}
        onSaved={(id) => {
          refresh();
          if (id === me?.id) void reload();
        }}
      />
    </Page>
  );
}

interface UserForm {
  username: string;
  full_name: string;
  role_code?: string;
  password?: string;
  active: number;
  unlock?: boolean;
}

const PASSWORD_RULE = {
  validator: (_: unknown, v?: string) => {
    if (!v) return Promise.resolve();
    if (v.length < 8) return Promise.reject(new Error('Mật khẩu tối thiểu 8 ký tự.'));
    if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return Promise.reject(new Error('Mật khẩu phải có cả chữ và số.'));
    return Promise.resolve();
  },
};

/** Thêm / sửa tài khoản: cùng các trường và cùng dữ liệu gửi lên như hộp thoại của trang cũ. */
function UserDrawer({
  target,
  roles,
  permLabels,
  onClose,
  onSaved,
}: {
  target: { user: AdminUser | null } | null;
  roles?: RolesData;
  permLabels: Record<string, string>;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const { message } = App.useApp();
  const phone = usePhone();
  const [form] = Form.useForm<UserForm>();
  const [ov, setOv] = useState<Record<string, Override>>({});
  // Giữ tài khoản đang sửa trong lúc ngăn kéo đóng dần, để tiêu đề / ô không nhảy sang "Thêm tài khoản"
  const [last, setLast] = useState(target);
  if (target && target !== last) setLast(target);
  const user = (target ?? last)?.user ?? null;
  const roleCode = Form.useWatch('role_code', form);
  const rolePerms = new Set(roles?.roles.find((r) => r.code === roleCode)?.permissions ?? []);

  useEffect(() => {
    if (!target) return;
    const u = target.user;
    form.resetFields();
    form.setFieldsValue({
      username: u?.username ?? '',
      full_name: u?.full_name ?? '',
      role_code: u?.role_code,
      password: '',
      active: u ? (u.active ? 1 : 0) : 1,
      unlock: false,
    });
    setOv(Object.fromEntries((u?.overrides ?? []).map((o) => [o.permission, o.allow ? 'allow' : 'deny'])));
  }, [target, form]);

  const save = useMutation({
    mutationFn: async (v: UserForm) => {
      const overrides = Object.entries(ov).map(([permission, s]) => ({ permission, allow: s === 'allow' }));
      if (user) {
        await api.patch(`/api/admin/users/${user.id}`, {
          full_name: v.full_name,
          role_code: v.role_code,
          active: v.active,
          password: v.password || undefined,
          overrides,
          unlock: v.unlock || undefined,
        });
        return user.id;
      }
      const r = await api.post<{ id: number }>('/api/admin/users', {
        username: v.username,
        full_name: v.full_name,
        role_code: v.role_code,
        password: v.password,
      });
      if (overrides.length) await api.patch(`/api/admin/users/${r.id}`, { overrides });
      return r.id;
    },
    onSuccess: (id) => {
      message.success('Đã lưu tài khoản.');
      onClose();
      onSaved(id);
    },
    onError: (e) => message.error(errText(e)),
  });

  const perms = Object.entries(roles?.permissions ?? permLabels);
  const ovCount = Object.keys(ov).length;

  return (
    <Drawer
      open={target != null}
      size={phone ? '100%' : 760}
      title={
        user ? (
          <span className="vhr-adm-drawer-title">
            <span className="vhr-ellipsis">Sửa tài khoản {user.username}</span>
            <UserStatus u={user} />
          </span>
        ) : (
          'Thêm tài khoản'
        )
      }
      onClose={onClose}
      destroyOnHidden
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button onClick={onClose}>Huỷ</Button>
          <Button
            type="primary"
            icon={user ? undefined : <UserAddOutlined />}
            loading={save.isPending}
            onClick={() => form.submit()}
          >
            Lưu
          </Button>
        </div>
      }
    >
      <Form<UserForm> form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item
              name="username"
              label="Tên đăng nhập"
              rules={
                user
                  ? []
                  : [
                      { required: true, message: 'Nhập tên đăng nhập' },
                      {
                        pattern: /^[a-zA-Z0-9._-]{3,40}$/,
                        message: 'Tên đăng nhập 3–40 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch.',
                      },
                    ]
              }
            >
              <Input disabled={!!user} autoComplete="off" placeholder="VD: nguyenvana" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="full_name" label="Họ tên" rules={[{ required: true, whitespace: true, message: 'Nhập họ tên' }]}>
              <Input placeholder="Nhập họ tên" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item name="role_code" label="Vai trò" rules={[{ required: true, message: 'Chọn vai trò' }]}>
              <Select
                placeholder="Chọn vai trò"
                loading={!roles}
                options={(roles?.roles ?? []).map((r) => ({ value: r.code, label: r.name }))}
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={user ? 12 : 24}>
            <Form.Item
              name="password"
              label={user ? 'Đặt lại mật khẩu (để trống nếu không đổi)' : 'Mật khẩu ban đầu'}
              extra={user ? 'Đặt lại thì người dùng bị đăng xuất và phải đổi mật khẩu khi đăng nhập.' : 'Người dùng phải đổi mật khẩu ở lần đăng nhập đầu.'}
              rules={user ? [PASSWORD_RULE] : [{ required: true, message: 'Nhập mật khẩu ban đầu' }, PASSWORD_RULE]}
            >
              <Input.Password autoComplete="new-password" placeholder="≥ 8 ký tự, có chữ và số" />
            </Form.Item>
          </Col>
          {user && (
            <Col xs={24} md={12}>
              <Form.Item name="active" label="Trạng thái">
                <Select
                  options={[
                    { value: 1, label: 'Hoạt động' },
                    { value: 0, label: 'Khoá' },
                  ]}
                />
              </Form.Item>
            </Col>
          )}
        </Row>
        {user?.locked_until && (
          <Form.Item name="unlock" valuePropName="checked">
            <Checkbox>Mở khoá đăng nhập</Checkbox>
          </Form.Item>
        )}
      </Form>

      <Collapse
        defaultActiveKey={user?.overrides.length ? ['ov'] : []}
        items={[
          {
            key: 'ov',
            label: `Quyền riêng (ngoài vai trò)${ovCount ? ` · ${ovCount}` : ''}`,
            children: (
              <>
                <p className="vhr-adm-note">
                  Quyền riêng cho phép cấp thêm hoặc thu hồi một quyền cụ thể cho từng người (VD: cấp quyền
                  xem báo cáo chi phí cho một nhân viên Hành chính).
                </p>
                <div className="vhr-adm-perm-grid">
                  {perms.map(([code, label]) => (
                    <div key={code} className={`vhr-adm-perm ov${ov[code] ? ` ${ov[code]}` : ''}`}>
                      <Select
                        size="small"
                        value={ov[code] ?? ''}
                        aria-label={label}
                        onChange={(v: string) =>
                          setOv((prev) => {
                            const next = { ...prev };
                            if (v === 'allow' || v === 'deny') next[code] = v;
                            else delete next[code];
                            return next;
                          })
                        }
                        options={[
                          { value: '', label: '—' },
                          { value: 'allow', label: 'Cấp thêm' },
                          { value: 'deny', label: 'Thu hồi' },
                        ]}
                      />
                      <span className="vhr-adm-perm-text">
                        <span className="vhr-adm-perm-label">{label}</span>
                        <span className="vhr-adm-perm-code">
                          {code}
                          {rolePerms.has(code) && <span className="vhr-adm-perm-role"> · vai trò đã có</span>}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ),
          },
        ]}
      />
    </Drawer>
  );
}
