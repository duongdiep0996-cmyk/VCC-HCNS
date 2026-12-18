import type { ComponentType } from 'react';
import { Navigate, useParams } from 'react-router';
import { Result } from 'antd';
import { useAuth } from '@/auth/useAuth';
import { ADMIN_TABS, type AdminTab } from './admin/common';
import UsersSection from './admin/UsersSection';
import RolesSection from './admin/RolesSection';
import AuditSection from './admin/AuditSection';
import BackupSection from './admin/BackupSection';
import './admin/admin.css';

const SECTIONS: Record<AdminTab, ComponentType> = {
  users: UsersSection,
  roles: RolesSection,
  audit: AuditSection,
  backup: BackupSection,
};

/**
 * Quản trị hệ thống (chuyển từ public/js/pages/admin.js). Mỗi phần là một route /admin/:tab, menu trái là điều hướng.
 * Phần không tồn tại hoặc không đủ quyền → chuyển sang phần đầu tiên người dùng được xem (cùng bảng quyền TABS cũ).
 */
export default function AdminPage() {
  const { tab } = useParams();
  const { can } = useAuth();
  const allowed = ADMIN_TABS.filter((t) => can(t.perm));
  const current = allowed.find((t) => t.key === tab);
  if (!current) {
    if (!allowed.length) {
      return <Result status="403" title="Không có quyền" subTitle="Tài khoản của bạn chưa được cấp quyền xem trang này." />;
    }
    return <Navigate to={`/admin/${allowed[0].key}`} replace />;
  }
  const Section = SECTIONS[current.key];
  return <Section key={current.key} />;
}
