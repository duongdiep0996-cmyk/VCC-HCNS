import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { AutoComplete, Button, Drawer, Dropdown, Grid, Input, Tooltip, type InputRef } from 'antd';
import {
  KeyOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoreOutlined,
  PlusCircleFilled,
  SafetyCertificateOutlined,
  SearchOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useAuth } from '@/auth/useAuth';
import { Logo, LogoMark } from '@/components/Logo';
import { AppLoader } from '@/components/AppLoader';
import { initials } from '@/utils/format';
import { PanelToggleIcon } from './icons';
import { findModule, visibleCreateActions, visibleModules, type NavItem, type NavModule } from './navigation';

const SIDEBAR_KEY = 'vhr.sidebarOpen';

function readSidebarOpen() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Mục điều hướng trong menu con. */
function NavEntry({ item, end, className }: { item: NavItem; end?: boolean; className?: (active: boolean) => string }) {
  const cls = className ?? (a => `vhr-nav-item${a ? ' active' : ''}`);
  return (
    <NavLink to={item.path} end={end} className={({ isActive }) => cls(isActive)}>
      {item.icon}
      <span>{item.label}</span>
    </NavLink>
  );
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Khung ứng dụng, theo kích thước màn hình (như Cam):
 * - Máy tính (≥ 1200px): rail phân hệ + menu con ghim được (đẩy nội dung) hoặc nổi khi rê chuột.
 * - Tablet (768–1199px): chỉ rail; chạm phân hệ có nhiều trang thì menu con nổi đè lên nội dung.
 * - Điện thoại (< 768px): thanh điều hướng dưới đáy + ngăn kéo menu đầy đủ.
 */
export function AppLayout() {
  const { me, canAny, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const screens = Grid.useBreakpoint();
  const phone = screens.md === false;
  const tablet = !phone && screens.xl === false;
  const searchRef = useRef<InputRef>(null);

  const modules = useMemo(() => visibleModules(canAny), [canAny]);
  const createActions = useMemo(() => visibleCreateActions(canAny), [canAny]);
  const current = findModule(modules, location.pathname) ?? modules[0];

  const [sidebarOpen, setSidebarOpen] = useState(readSidebarOpen);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [suppressHover, setSuppressHover] = useState(false);
  const [overlayKey, setOverlayKey] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');

  const pinned = sidebarOpen && !tablet;
  const peek = !pinned && (overlayKey != null || (hoverKey != null && !suppressHover));
  const expanded = pinned || peek;

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? '1' : '0');
    } catch {
      /* bỏ qua */
    }
  }, [sidebarOpen]);

  // Ctrl/⌘ + K: nhảy tới ô tìm kiếm
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') setOverlayKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setDrawerOpen(false), [location.pathname]);
  useEffect(() => setOverlayKey(null), [tablet, phone]);

  const searchOptions = useMemo(() => {
    const term = norm(search.trim());
    const pages = modules.flatMap(m =>
      m.items.map(i => ({
        value: i.path,
        label: m.items.length === 1 && m.rail === i.label ? i.label : `${m.rail} › ${i.label}`,
        text: `${m.label} ${i.label}`,
      })),
    );
    const extra = [{ value: '/account?tab=password', label: 'Tài khoản › Đổi mật khẩu', text: 'Tài khoản đổi mật khẩu' }];
    const creates = createActions.map(a => ({ value: a.path, label: `Tạo mới › ${a.label}`, text: `Tạo mới ${a.label}` }));
    const fns = [...pages, ...extra, ...creates].filter(o => !term || norm(o.text + ' ' + o.label).includes(term)).map(({ value, label }) => ({ value, label }));
    const groups: { label: ReactNode; options: { value: string; label: ReactNode }[] }[] = [];
    if (fns.length) groups.push({ label: 'Chức năng', options: fns });
    return groups;
  }, [modules, createActions, search]);

  const go = (value: string) => navigate(value);

  const displayName = me?.full_name || me?.username || '';
  const roleName = me?.roleName || me?.role || '';
  const hover = (key: string | undefined) => {
    if (key && !suppressHover) setHoverKey(key);
  };
  const shown = modules.find(m => m.key === (overlayKey ?? hoverKey)) ?? current;
  const bottomMods = modules.filter(m => m.key !== 'account');
  const bottomNav = phone && bottomMods.length > 1;
  const bottomHead = bottomMods.length > 5 ? bottomMods.slice(0, 4) : bottomMods;
  const firstPath = (m: NavModule) => m.items[0].path;

  const openModule = (m: NavModule) => {
    setHoverKey(null);
    setSuppressHover(false);
    const first = m.items[0];
    if (tablet) {
      const multi = m.items.length > 1;
      if (first && (!multi || current?.key !== m.key)) navigate(first.path);
      setOverlayKey(multi && overlayKey !== m.key ? m.key : null);
      return;
    }
    setSidebarOpen(true);
    if (first && current?.key !== m.key) navigate(first.path);
  };

  const navList = (m: NavModule) => (
    <div className="vhr-nav-list">
      {m.items.map(i => (
        // Mục cha của mục khác trong cùng phân hệ (/expense ⊃ /expense/advances) chỉ sáng khi đúng đường dẫn
        <NavEntry key={i.path} item={i} end={i.path === '/' || m.items.some(o => o !== i && o.path.startsWith(`${i.path}/`))} />
      ))}
    </div>
  );

  const createMenu = {
    items: createActions.map(a => ({ key: a.path, icon: a.icon, label: a.label, onClick: () => go(a.path) })),
  };

  const accountMenu = {
    items: [
      {
        key: 'who',
        disabled: true,
        label: (
          <div className="vhr-menu-who">
            <div className="vhr-menu-who-name">{displayName}</div>
            <div className="vhr-menu-who-email">{me?.username} · {roleName}</div>
          </div>
        ),
      },
      { type: 'divider' as const },
      { key: 'account', icon: <UserOutlined />, label: 'Thông tin tài khoản', onClick: () => navigate('/account') },
      { key: 'password', icon: <KeyOutlined />, label: 'Đổi mật khẩu', onClick: () => navigate('/account?tab=password') },
      { type: 'divider' as const },
      { key: 'logout', icon: <LogoutOutlined />, danger: true, label: 'Đăng xuất', onClick: () => void logout() },
    ],
  };

  return (
    <div className={`vhr-shell${phone ? ' is-phone' : tablet ? ' is-tablet' : ''}`}>
      <header className="vhr-header">
        <div className="vhr-header-left">
          {phone && (
            <button type="button" className="vhr-header-icon" aria-label="Mở menu" onClick={() => setDrawerOpen(true)}>
              <MenuOutlined />
            </button>
          )}
          <NavLink to="/" className="vhr-logo" aria-label="Về trang chủ">
            <span className="vhr-logo-badge" style={{ width: 34, height: 34 }}>
              <LogoMark size={26} />
            </span>
            {!phone && (
              <span className="vhr-logo-word">
                VCCONS <span className="vhr-logo-accent">HR</span>
              </span>
            )}
          </NavLink>
        </div>

        <div className="vhr-header-center">
          <AutoComplete
            className="vhr-header-search"
            options={searchOptions}
            value={search}
            onChange={setSearch}
            onSelect={(value: string) => {
              setSearch('');
              searchRef.current?.blur();
              go(value);
            }}
            popupMatchSelectWidth
          >
            <Input
              ref={searchRef}
              prefix={<SearchOutlined style={{ color: '#9aa6b8' }} />}
              suffix={phone ? undefined : <span className="vhr-kbd">Ctrl K</span>}
              placeholder={phone ? 'Tìm kiếm' : 'Tìm kiếm chức năng'}
              aria-label="Tìm kiếm"
            />
          </AutoComplete>
        </div>

        <div className="vhr-header-actions">
          <span className="vhr-header-chip" title={roleName}>
            <SafetyCertificateOutlined />
            <span className="vhr-header-chip-text">{roleName}</span>
          </span>
          <Dropdown trigger={['click']} placement="bottomRight" menu={accountMenu}>
            <button type="button" className="vhr-avatar" title={displayName} aria-label="Tài khoản">
              {initials(me?.full_name, me?.username)}
            </button>
          </Dropdown>
        </div>
      </header>

      <div className="vhr-body">
        {!phone && (
          <aside
            className={`vhr-left${pinned ? ' pinned' : ''}${peek ? ' peek' : ''}`}
            onMouseLeave={() => {
              setHoverKey(null);
              setSuppressHover(false);
            }}
          >
            {createActions.length > 0 && (
              <div className={`vhr-left-top${expanded ? '' : ' compact'}`} onPointerEnter={e => e.pointerType === 'mouse' && hover(current?.key)}>
                <Dropdown trigger={['click']} menu={createMenu}>
                  {expanded ? (
                    <Button type="primary" className="vhr-create-btn" icon={<PlusCircleFilled />}>
                      Tạo mới
                    </Button>
                  ) : (
                    <Button type="primary" className="vhr-create-btn-square" icon={<PlusCircleFilled />} aria-label="Tạo mới" />
                  )}
                </Dropdown>
              </div>
            )}
            <div className="vhr-left-main">
              <nav className="vhr-rail" aria-label="Phân hệ">
                {modules.map(m => (
                  <button
                    key={m.key}
                    type="button"
                    className={`vhr-rail-item${m.key === current?.key ? ' active' : ''}${m.key === (overlayKey ?? hoverKey) ? ' hovered' : ''}`}
                    aria-current={m.key === current?.key ? 'page' : undefined}
                    onPointerEnter={e => e.pointerType === 'mouse' && hover(m.key)}
                    onClick={() => openModule(m)}
                  >
                    <span className="vhr-rail-icon">{m.icon}</span>
                    <span>{m.rail}</span>
                  </button>
                ))}
                <span className="vhr-rail-spacer" />
                {!tablet && (
                  <Tooltip title={sidebarOpen ? 'Thu gọn' : 'Mở rộng'} placement="right">
                    <button
                      type="button"
                      className={`vhr-rail-toggle${sidebarOpen ? ' on' : ''}`}
                      aria-label={sidebarOpen ? 'Thu gọn' : 'Mở rộng'}
                      aria-expanded={sidebarOpen}
                      onClick={() => {
                        setHoverKey(null);
                        setSuppressHover(sidebarOpen);
                        setSidebarOpen(v => !v);
                      }}
                    >
                      <PanelToggleIcon open={sidebarOpen} />
                    </button>
                  </Tooltip>
                )}
              </nav>

              <nav
                className="vhr-sidebar"
                aria-label="Chức năng"
                inert={!expanded}
                onClickCapture={e => {
                  if (!(e.target as HTMLElement).closest('a.vhr-nav-item')) return;
                  if (tablet) {
                    setOverlayKey(null);
                    setHoverKey(null);
                    setSuppressHover(true);
                  } else if (!sidebarOpen) {
                    setSidebarOpen(true);
                    setHoverKey(null);
                  }
                }}
              >
                {shown && (
                  <>
                    <div className="vhr-sidebar-title">{shown.label}</div>
                    {navList(shown)}
                  </>
                )}
              </nav>
            </div>
          </aside>
        )}
        {tablet && overlayKey && <div className="vhr-left-backdrop" onClick={() => setOverlayKey(null)} aria-hidden="true" />}

        <Drawer
          open={phone && drawerOpen}
          onClose={() => setDrawerOpen(false)}
          placement="left"
          size={300}
          className="vhr-drawer"
          title={<Logo size={26} />}
        >
          <div className="vhr-drawer-who">
            <span className="vhr-avatar small">{initials(me?.full_name, me?.username)}</span>
            <span style={{ minWidth: 0 }}>
              <strong>{displayName}</strong>
              <small>{roleName}</small>
            </span>
          </div>
          {createActions.length > 0 && (
            <Dropdown trigger={['click']} menu={createMenu}>
              <Button type="primary" className="vhr-create-btn" icon={<PlusCircleFilled />} style={{ marginBottom: 16 }}>
                Tạo mới
              </Button>
            </Dropdown>
          )}
          {modules.map(m => (
            <div key={m.key} className="vhr-drawer-group">
              <div className="vhr-sidebar-title" style={{ marginInline: 0 }}>{m.label}</div>
              {navList(m)}
            </div>
          ))}
          <button type="button" className="vhr-nav-item vhr-drawer-logout" onClick={() => void logout()}>
            <LogoutOutlined />
            <span>Đăng xuất</span>
          </button>
        </Drawer>

        <main className={`vhr-content${bottomNav ? ' with-bottom-nav' : ''}`}>
          <Suspense fallback={<AppLoader fullscreen={false} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      {bottomNav && (
        <nav className="vhr-bottom-nav" aria-label="Điều hướng chính">
          {bottomHead.map(m => (
            <NavLink
              key={m.key}
              to={firstPath(m)}
              className={() => `vhr-bottom-item${m.key === current?.key ? ' active' : ''}`}
              aria-current={m.key === current?.key ? 'page' : undefined}
            >
              <span className="vhr-bottom-icon">{m.icon}</span>
              <span className="vhr-bottom-label">{m.rail}</span>
            </NavLink>
          ))}
          {bottomHead.length < bottomMods.length && (
            <button
              type="button"
              className={`vhr-bottom-item${bottomHead.some(m => m.key === current?.key) ? '' : ' active'}`}
              onClick={() => setDrawerOpen(true)}
            >
              <span className="vhr-bottom-icon"><MoreOutlined /></span>
              <span className="vhr-bottom-label">Khác</span>
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
