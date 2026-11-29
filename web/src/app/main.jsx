import React, { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { api, current, setSession, subscribe } from '../api/client.js';
import { ActionForm, Dialog, Field, Loading, roles } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import './app.css';

const Accounts = lazy(() => import('../features/accounts.jsx'));
const Projects = lazy(() => import('../features/projects.jsx'));
const Schedules = lazy(() => import('../features/schedules.jsx'));
const Statistics = lazy(() => import('../features/reporting.jsx').then(module => ({ default: module.Statistics })));
const Notices = lazy(() => import('../features/reporting.jsx').then(module => ({ default: module.Notices })));
const navigation = {
  DIRECTOR: [['projects', 'Theo dõi nhân viên', 'users'], ['statistics', 'Thống kê', 'chart'], ['schedules', 'Lịch chờ duyệt', 'calendar'], ['notices', 'Thông báo và báo cáo', 'bell'], ['accounts', 'Tài khoản', 'shield']],
  EMPLOYEE: [['projects', 'Dự án của tôi', 'folder']],
  ADMIN: [['accounts', 'Quản lý tài khoản', 'shield']],
};
const pages = { accounts: Accounts, projects: Projects, statistics: Statistics, schedules: Schedules, notices: Notices };
const currentTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
});

function Logo({ dark = false }) {
  return <div className={'logo' + (dark ? ' logo--dark' : '')}>
    <span className="logo-mark"><Icon name="layers" size={23} /></span>
    <span><strong>Phát triển quỹ đất</strong><small>Trung tâm PTQĐ</small></span>
  </div>;
}

function Login({ reason }) {
  const [visible, setVisible] = useState(false);
  return <main className="login">
    <div className="login-visual">
      <Logo dark />
      <div className="login-copy">
        <span className="login-kicker"><span /> Hệ thống quản lý nội bộ</span>
        <h1>Quản lý tiến độ<br />thu hồi đất</h1>
        <p>Theo dõi nhân sự, hồ sơ và tiến độ 12 bước trong từng dự án.</p>
      </div>
      <div className="login-map" aria-hidden="true" />
    </div>
    <div className="login-area">
      <div className="login-card">
        <span className="section-icon"><Icon name="shield" size={24} /></span>
        <h2>Đăng nhập</h2>
        <p className="muted">Sử dụng tài khoản do Trung tâm cấp.</p>
        {reason && <p role="alert" className="feedback error">{reason}</p>}
        <ActionForm className="login-form" label="Đăng nhập" icon="arrow" run={async body => setSession(await api('/auth/login', { method: 'POST', body }))}>
          <Field label="Tên đăng nhập" name="username" autoComplete="username" required />
          <div className="password-wrap">
            <Field label="Mật khẩu" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required />
            <button type="button" className="icon-button password-toggle" aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onClick={() => setVisible(!visible)}><Icon name={visible ? 'eyeOff' : 'eye'} /></button>
          </div>
        </ActionForm>
      </div>
    </div>
  </main>;
}

function NavLinks({ items, page, onNavigate }) {
  return <nav aria-label="Điều hướng chính">
    {items.map(([key, label, icon]) => <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined}
      onClick={() => onNavigate(key)}><Icon name={icon} /><span>{label}</span><Icon name="chevron" size={15} /></a>)}
  </nav>;
}

function Workspace({ user, rememberLogout }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const updateTime = () => setNow(new Date());
    const timer = window.setInterval(updateTime, 30_000);
    document.addEventListener('visibilitychange', updateTime);
    window.addEventListener('focus', updateTime);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateTime);
      window.removeEventListener('focus', updateTime);
    };
  }, []);
  const items = navigation[user.role];
  const validPage = () => items.find(([id]) => location.hash === '#' + id)?.[0] ?? items[0][0];
  const [page, setPage] = useState(validPage);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const main = useRef(null);
  const role = roles[user.role];
  const label = items.find(([key]) => key === page)[1];
  const Page = pages[page];

  useEffect(() => {
    const handle = () => setPage(validPage());
    window.addEventListener('hashchange', handle);
    return () => window.removeEventListener('hashchange', handle);
  }, [items]);

  function navigate(key) {
    setPage(key);
    setMobileOpen(false);
    requestAnimationFrame(() => main.current?.focus());
  }

  async function logout() {
    setLoggingOut(true);
    try { await api('/auth/logout', { method: 'POST' }); }
    catch (error) {
      if (error.status !== 401) rememberLogout('Phiên đã đóng trên thiết bị này. Máy chủ chưa xác nhận đăng xuất.');
    } finally { setSession(null); }
  }

  const profile = <><span className="avatar">{user.role === 'DIRECTOR' ? 'GĐ' : user.role === 'ADMIN' ? 'QT' : 'NV'}</span><span>{role}</span></>;
  const signOut = <button type="button" className="sign-out" onClick={logout} disabled={loggingOut}><Icon name="logout" size={18} />{loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</button>;

  return <div className="workspace">
    <a href="#main-content" className="skip-link" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Đến nội dung chính</a>
    <aside className="sidebar">
      <a className="brand-home" href={'#' + items[0][0]} onClick={() => navigate(items[0][0])}><Logo dark /></a>
      <p className="nav-label">Không gian làm việc</p>
      <NavLinks items={items} page={page} onNavigate={navigate} />
      <div className="sidebar-footer"><div className="profile">{profile}</div>{signOut}</div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <button type="button" className="icon-button mobile-menu" aria-label="Mở điều hướng" onClick={() => setMobileOpen(true)}><Icon name="menu" /></button>
        <div className="breadcrumb"><span>Không gian làm việc</span><Icon name="chevron" size={15} /><strong>{label}</strong></div>
        <div className="topbar-date"><Icon name="calendar" size={17} /><time dateTime={now.toISOString()}>{currentTime.format(now)}</time></div>
        <div className="profile topbar-profile">{profile}</div>
      </header>
      <main ref={main} id="main-content" className="content" tabIndex={-1}>
        <Suspense fallback={<Loading />}><Page key={page} user={user} navigate={key => { location.hash = key; navigate(key); }} /></Suspense>
      </main>
    </div>
    {mobileOpen && <Dialog title="Điều hướng" className="mobile-drawer" onClose={() => setMobileOpen(false)}>
      <NavLinks items={items} page={page} onNavigate={navigate} />{signOut}
    </Dialog>}
  </div>;
}

function App() {
  const user = useSyncExternalStore(subscribe, current, current);
  const [logoutNote, setLogoutNote] = useState('');
  return user && navigation[user.role]
    ? <Workspace key={user.accountId} user={user} rememberLogout={setLogoutNote} />
    : <Login reason={logoutNote} />;
}

createRoot(document.getElementById('root')).render(<App />);
