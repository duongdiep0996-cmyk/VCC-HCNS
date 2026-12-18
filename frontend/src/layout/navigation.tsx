import type { ReactNode } from 'react';
import {
  AccountBookOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  CalculatorOutlined,
  ClusterOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DiffOutlined,
  FileDoneOutlined,
  FolderOpenOutlined,
  IdcardOutlined,
  KeyOutlined,
  ProfileOutlined,
  ScheduleOutlined,
  SettingOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';

/**
 * Điều hướng theo định dạng Cam: cột rail là các phân hệ (icon + nhãn ngắn), menu con là các trang của phân hệ.
 * Phân hệ mới (hồ sơ nhân sự văn phòng, tiền lương, tài sản...) thêm một mục vào MODULES.
 */
export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  /** Cần ít nhất một trong các quyền này; trống = ai cũng thấy. */
  any?: string[];
}

export interface NavModule {
  key: string;
  rail: string;
  label: string;
  icon: ReactNode;
  items: NavItem[];
}

export const EXP_DOC = ['expense.view', 'expense.create', 'expense.check', 'expense.approve', 'fund.manage'];
export const EXP_ANY = [...EXP_DOC, 'expense.catalog', 'expense.report', 'expense.unlock'];

export const MODULES: NavModule[] = [
  {
    key: 'expense', rail: 'Chi phí', label: 'Chi phí hành chính', icon: <AccountBookOutlined />,
    items: [
      { path: '/expense', label: 'Tổng quan chi phí', icon: <DashboardOutlined />, any: ['expense.report'] },
      { path: '/expense/advances', label: 'Tạm ứng', icon: <WalletOutlined />, any: EXP_DOC },
      { path: '/expense/settlements', label: 'Hoàn ứng', icon: <FileDoneOutlined />, any: EXP_DOC },
      { path: '/expense/reconcile', label: 'Đối chiếu & cân đối', icon: <DiffOutlined />, any: EXP_DOC },
      { path: '/expense/funds', label: 'Quỹ tiền mặt', icon: <CalculatorOutlined />, any: EXP_DOC },
      { path: '/expense/reports', label: 'Báo cáo chi phí', icon: <BarChartOutlined />, any: ['expense.report'] },
    ],
  },
  {
    key: 'catalog', rail: 'Danh mục', label: 'Danh mục', icon: <FolderOpenOutlined />,
    items: [
      { path: '/expense/catalog/cost_categories', label: 'Mã chi phí', icon: <TagsOutlined />, any: EXP_ANY },
      { path: '/expense/catalog/cost_groups', label: 'Nhóm chi phí', icon: <ProfileOutlined />, any: ['expense.catalog'] },
      { path: '/expense/catalog/departments', label: 'Phòng ban', icon: <ClusterOutlined />, any: EXP_ANY },
      { path: '/expense/catalog/staff', label: 'Nhân sự văn phòng', icon: <TeamOutlined />, any: EXP_ANY },
      { path: '/expense/catalog/cash_funds', label: 'Danh sách quỹ', icon: <BankOutlined />, any: ['expense.catalog', 'fund.manage'] },
      { path: '/expense/catalog/mgmt_periods', label: 'Kỳ quản lý', icon: <ScheduleOutlined />, any: EXP_ANY },
      { path: '/catalog/companies', label: 'Công ty', icon: <BankOutlined />, any: ['catalog.view', 'catalog.manage'] },
    ],
  },
  {
    key: 'system', rail: 'Hệ thống', label: 'Quản trị hệ thống', icon: <SettingOutlined />,
    items: [
      { path: '/admin/users', label: 'Tài khoản người dùng', icon: <UserOutlined />, any: ['user.manage'] },
      { path: '/admin/roles', label: 'Vai trò & quyền', icon: <KeyOutlined />, any: ['user.manage'] },
      { path: '/admin/audit', label: 'Nhật ký thao tác', icon: <AuditOutlined />, any: ['audit.view'] },
      { path: '/admin/backup', label: 'Sao lưu', icon: <DatabaseOutlined />, any: ['backup.run'] },
    ],
  },
  {
    key: 'account', rail: 'Tài khoản', label: 'Tài khoản', icon: <UserOutlined />,
    items: [{ path: '/account', label: 'Tài khoản của tôi', icon: <IdcardOutlined /> }],
  },
];

/** Nút "Tạo mới". */
export const CREATE_ACTIONS: NavItem[] = [
  { path: '/expense/advances/new', label: 'Phiếu tạm ứng', icon: <WalletOutlined />, any: ['expense.create'] },
  { path: '/expense/settlements/new', label: 'Phiếu hoàn ứng', icon: <FileDoneOutlined />, any: ['expense.create'] },
];

type CanAny = (...codes: string[]) => boolean;
const allowed = (item: NavItem, canAny: CanAny) => !item.any?.length || canAny(...item.any);

export function visibleModules(canAny: CanAny): NavModule[] {
  return MODULES.map(m => ({ ...m, items: m.items.filter(i => allowed(i, canAny)) })).filter(m => m.items.length > 0);
}
export const visibleCreateActions = (canAny: CanAny) => CREATE_ACTIONS.filter(a => allowed(a, canAny));

/** Phân hệ chứa trang hiện tại: đường dẫn dài nhất khớp với URL. */
export function findModule(modules: NavModule[], pathname: string) {
  let best: { module: NavModule; length: number } | undefined;
  for (const m of modules) {
    for (const i of m.items) {
      const match = i.path === '/' ? pathname === '/' : pathname === i.path || pathname.startsWith(`${i.path}/`);
      if (match && (!best || i.path.length > best.length)) best = { module: m, length: i.path.length };
    }
  }
  return best?.module;
}
