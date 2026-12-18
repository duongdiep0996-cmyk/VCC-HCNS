import { lazy, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { Result } from 'antd';
import { RequireAuth, RequirePerm } from '@/auth/guards';
import { useAuth } from '@/auth/useAuth';
import { AppLayout } from '@/layout/AppLayout';
import { EXP_ANY, EXP_DOC, MODULES } from '@/layout/navigation';
import LoginPage from '@/pages/LoginPage';
import { RouteError } from '@/components/RouteError';

/* Để riêng, không tạo trong App.tsx: router bị tạo lại thì mọi trang bị dựng lại từ đầu. */

const CatalogsPage = lazy(() => import('@/pages/CatalogsPage'));
const AdminPage = lazy(() => import('@/pages/AdminPage'));
const AccountPage = lazy(() => import('@/pages/AccountPage'));
// Phân hệ chi phí hành chính
const ExpenseCatalogPage = lazy(() => import('@/pages/expense/ExpenseCatalogPage'));
const AdvancesPage = lazy(() => import('@/pages/expense/AdvancesPage'));
const AdvanceDetailPage = lazy(() => import('@/pages/expense/AdvanceDetailPage'));
const SettlementsPage = lazy(() => import('@/pages/expense/SettlementsPage'));
const SettlementDetailPage = lazy(() => import('@/pages/expense/SettlementDetailPage'));
const ReconcileListPage = lazy(() => import('@/pages/expense/ReconcilePage').then((m) => ({ default: m.ReconcileListPage })));
const ReconcileDetailPage = lazy(() => import('@/pages/expense/ReconcilePage').then((m) => ({ default: m.ReconcileDetailPage })));
const FundsPage = lazy(() => import('@/pages/expense/FundsPage').then((m) => ({ default: m.FundsPage })));
const FundLedgerPage = lazy(() => import('@/pages/expense/FundsPage').then((m) => ({ default: m.FundLedgerPage })));
const ExpenseDashboardPage = lazy(() => import('@/pages/expense/ExpenseReportsPage').then((m) => ({ default: m.ExpenseDashboardPage })));
const ExpenseReportsIndex = lazy(() => import('@/pages/expense/ExpenseReportsPage').then((m) => ({ default: m.ExpenseReportsIndex })));
const ExpenseReportPage = lazy(() => import('@/pages/expense/ExpenseReportsPage').then((m) => ({ default: m.ExpenseReportPage })));

const guard = (any: string[], page: ReactNode) => <RequirePerm any={any}>{page}</RequirePerm>;

/** Trang chủ: chuyển tới trang đầu tiên trong menu mà tài khoản được mở (Tổng quan chi phí → Tạm ứng → ...). */
function Home() {
  const { canAny } = useAuth();
  const first = MODULES.flatMap((m) => m.items).find((i) => !i.any?.length || canAny(...i.any));
  return <Navigate to={first?.path ?? '/account'} replace />;
}

export const router = createBrowserRouter(
  [
    { path: '/login', element: <LoginPage /> },
    {
      path: '/',
      errorElement: <RouteError />,
      element: (
        <RequireAuth>
          <AppLayout />
        </RequireAuth>
      ),
      children: [
        {
          // Lỗi trong một trang chỉ thay phần nội dung, giữ khung (menu, header)
          errorElement: <RouteError />,
          children: [
            { index: true, element: <Home /> },
            { path: 'catalog/:table', element: guard(['catalog.view', 'catalog.manage'], <CatalogsPage />) },
            { path: 'admin/:tab?', element: guard(['user.manage', 'audit.view', 'backup.run'], <AdminPage />) },
            { path: 'expense', element: guard(['expense.report'], <ExpenseDashboardPage />) },
            { path: 'expense/advances', element: guard(EXP_DOC, <AdvancesPage />) },
            { path: 'expense/advances/:id', element: guard(EXP_DOC, <AdvanceDetailPage />) },
            { path: 'expense/settlements', element: guard(EXP_DOC, <SettlementsPage />) },
            { path: 'expense/settlements/:id', element: guard(EXP_DOC, <SettlementDetailPage />) },
            { path: 'expense/reconcile', element: guard(EXP_DOC, <ReconcileListPage />) },
            { path: 'expense/reconcile/:advanceId', element: guard(EXP_DOC, <ReconcileDetailPage />) },
            { path: 'expense/funds', element: guard(EXP_DOC, <FundsPage />) },
            { path: 'expense/funds/:id', element: guard(EXP_DOC, <FundLedgerPage />) },
            { path: 'expense/reports', element: guard(['expense.report'], <ExpenseReportsIndex />) },
            { path: 'expense/reports/:key', element: guard(['expense.report'], <ExpenseReportPage />) },
            { path: 'expense/catalog/:kind', element: guard(EXP_ANY, <ExpenseCatalogPage />) },
            { path: 'account', element: <AccountPage /> },
            { path: '*', element: <Result status="404" title="Không tìm thấy trang" /> },
          ],
        },
      ],
    },
  ],
);
