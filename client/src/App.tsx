import { useEffect, useState } from 'react';
import { api, fd, isTokenExpired, User } from './api';
import { AiChat } from './components/AiChat';
import { Accounts, Dashboard, Loans, Members, Transactions } from './pages/CorePages';
import { CustomerPortal } from './pages/CustomerPortal';
import { PigmyPage } from './pages/PigmyPage';
import {
  Accounting,
  Audit,
  Branches,
  HR,
  Notifications,
  Payments,
  Reports,
} from './pages/EnterprisePages';

const BANK_NAME = 'SHRI CHIDAMBARA SOUHARADA PATTINA SAHAKARI NIYAMITA';
const BANK_LOCATION = 'BENGALURU';
const BANK_TAGLINE = 'Together for a Prosperous Future';
const LOGO_SRC = '/assets/shri-chidambara-cooperative-bank-logo.png';
const LOGO_ALT = 'Shri Chidambara Souharada Pattina Sahakari Niyamita, Bengaluru Official Logo';

function BankLogo({ variant }: { variant: 'full' | 'compact' }) {
  const [missing, setMissing] = useState(false);

  if (missing) {
    if (variant === 'compact') return null;
    return (
      <div className="logo-missing-note" role="status">
        Official logo pending placement at <code>client/public{LOGO_SRC}</code>
      </div>
    );
  }

  return (
    <img
      src={LOGO_SRC}
      alt={LOGO_ALT}
      className={`bank-logo ${variant === 'full' ? 'bank-logo-full' : 'bank-logo-compact'}`}
      onError={() => setMissing(true)}
    />
  );
}

function Login({
  onOk,
  notice,
  onClearNotice,
}: {
  onOk: (u: User) => void;
  notice?: string;
  onClearNotice: () => void;
}) {
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const displayError = err || notice || '';

  return (
    <div className="login-page">
      <div className="login-header-bar">
        <span><strong>{BANK_NAME}</strong> · {BANK_LOCATION}</span>
        <span>Core Cooperative Banking Portal</span>
      </div>

      <div className="login-center">
        <div className="login-card">
          <div className="login-brand">
            <BankLogo variant="full" />
            <h1 className="login-bank-name">{BANK_NAME}</h1>
            <div className="login-bank-loc">{BANK_LOCATION}</div>
            <div className="login-tagline">{BANK_TAGLINE}</div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <button
              type="button"
              className={`btn sm ${mode === 'signin' ? '' : 'alt'}`}
              style={{ flex: 1, opacity: mode === 'signin' ? 1 : 0.7 }}
              onClick={() => { setMode('signin'); setErr(''); onClearNotice(); }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`btn sm ${mode === 'signup' ? '' : 'alt'}`}
              style={{ flex: 1, opacity: mode === 'signup' ? 1 : 0.7 }}
              onClick={() => { setMode('signup'); setErr(''); onClearNotice(); }}
            >
              Customer Signup
            </button>
          </div>

          {mode === 'signin' ? (
          <form
            className="login-form"
            onSubmit={async (e) => {
              const f = fd(e);
              if (loading) return;
              onClearNotice();
              const username = String(f.username ?? '').trim();
              const password = String(f.password ?? '');
              if (!username) {
                setErr('Please enter your username.');
                return;
              }
              if (!password) {
                setErr('Please enter your password.');
                return;
              }
              setLoading(true);
              setErr('');
              try {
                const d = await api('/auth/login', 'POST', { username, password });
                sessionStorage.setItem('t', d.token);
                sessionStorage.setItem('u', JSON.stringify(d.user));
                onOk(d.user);
              } catch (error) {
                setErr(error instanceof Error ? error.message : 'Sign-in failed. Please try again.');
              } finally {
                setLoading(false);
              }
            }}
          >
            <label>
              Username
              <input
                name="username"
                placeholder="Staff or Customer username"
                autoFocus
                autoComplete="username"
                required
              />
            </label>

            <label>
              Password
              <div className="password-wrap">
                <input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            {displayError && (
              <div className="err" role="alert">
                {displayError}
              </div>
            )}

            <button className="btn login-submit" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
          ) : (
          <form
            className="login-form"
            onSubmit={async (e) => {
              const f = fd(e);
              if (loading) return;
              onClearNotice();
              setLoading(true);
              setErr('');
              try {
                const d = await api('/auth/customer-register', 'POST', {
                  name: f.name,
                  account_number: f.account_number,
                  phone: f.phone,
                  email: f.email,
                  username: f.username,
                  password: f.password,
                });
                sessionStorage.setItem('t', d.token);
                sessionStorage.setItem('u', JSON.stringify(d.user));
                onOk(d.user);
              } catch (error) {
                setErr(error instanceof Error ? error.message : 'Signup failed. Please check your details.');
              } finally {
                setLoading(false);
              }
            }}
          >
            <label>
              Full Name
              <input name="name" placeholder="Your full name" required />
            </label>
            <label>
              Mobile Number
              <input name="phone" type="tel" placeholder="10-digit mobile number" required />
            </label>
            <label>
              Email ID
              <input name="email" type="email" placeholder="you@example.com" required />
            </label>
            <label>
              Bank Account Number (Optional)
              <input name="account_number" placeholder="Leave blank to auto-open savings account" />
            </label>
            <label>
              Create Login Username
              <input name="username" placeholder="Choose a username" required />
            </label>
            <label>
              Create Password (min 6 chars)
              <input name="password" type="password" minLength={6} placeholder="Create a password" required />
            </label>
            {displayError && (
              <div className="err" role="alert">
                {displayError}
              </div>
            )}
            <button className="btn login-submit" disabled={loading}>
              {loading ? 'Creating Login...' : 'Activate & Sign In'}
            </button>
          </form>
          )}
        </div>
      </div>

      <footer className="login-footer">
        {BANK_NAME}, {BANK_LOCATION} · Authorized Staff Access Only · Powered by CoopSphere
      </footer>
    </div>
  );
}

function getStoredUser(): User | null {
  const token = sessionStorage.getItem('t') || '';
  if (!token || isTokenExpired(token)) {
    sessionStorage.removeItem('t');
    sessionStorage.removeItem('u');
    return null;
  }
  try {
    const user = JSON.parse(sessionStorage.getItem('u') || 'null');
    if (user && typeof user.id === 'string' && typeof user.role === 'string') {
      return user;
    }
  } catch {
    // Discard malformed session data and return to the sign-in screen.
  }
  sessionStorage.removeItem('t');
  sessionStorage.removeItem('u');
  return null;
}

type NavDef = {
  key: string;
  label: string;
  short: string;
  roles?: string[];
  element: (u: User, onNav: (v: string) => void) => JSX.Element;
};

const STAFF_ROLES = ['admin', 'manager', 'officer', 'cashier', 'accountant', 'auditor'];

const NAV_ITEMS: NavDef[] = [
  {
    key: 'Portal',
    label: 'My Banking',
    short: 'MY',
    roles: ['member'],
    element: () => <CustomerPortal />,
  },
  {
    key: 'Dashboard',
    label: 'Dashboard',
    short: 'DB',
    roles: STAFF_ROLES,
    element: (u, onNav) => <Dashboard onNav={onNav} userName={u.name} />,
  },
  {
    key: 'Members',
    label: 'Customer Management',
    short: 'CM',
    roles: STAFF_ROLES,
    element: (u) => <Members role={u.role} />,
  },
  {
    key: 'Accounts',
    label: 'Account Management',
    short: 'AM',
    roles: STAFF_ROLES,
    element: (u) => <Accounts role={u.role} />,
  },
  {
    key: 'Transactions',
    label: 'Transactions',
    short: 'TX',
    roles: STAFF_ROLES,
    element: (u) => <Transactions role={u.role} />,
  },
  {
    key: 'Loans',
    label: 'Loan Management',
    short: 'LN',
    roles: STAFF_ROLES,
    element: (u) => <Loans role={u.role} />,
  },
  {
    key: 'Pigmy',
    label: 'Pigmy Collection',
    short: 'PG',
    roles: ['cashier', 'officer', 'manager', 'admin'],
    element: (u) => <PigmyPage role={u.role} />,
  },
  {
    key: 'Payments',
    label: 'Payments & Transfers',
    short: 'PY',
    roles: ['cashier', 'officer', 'manager', 'admin', 'accountant'],
    element: (u) => <Payments role={u.role} />,
  },
  {
    key: 'Accounting',
    label: 'General Ledger',
    short: 'GL',
    roles: ['accountant', 'manager', 'admin', 'auditor'],
    element: (u) => <Accounting role={u.role} />,
  },
  {
    key: 'Reports',
    label: 'Financial Reports',
    short: 'FR',
    roles: ['accountant', 'manager', 'admin', 'auditor', 'officer'],
    element: () => <Reports />,
  },
  {
    key: 'Branches',
    label: 'Branch Management',
    short: 'BR',
    roles: ['manager', 'admin', 'auditor'],
    element: (u) => <Branches role={u.role} />,
  },
  {
    key: 'HR',
    label: 'Staff & HR',
    short: 'HR',
    roles: ['manager', 'admin'],
    element: (u) => <HR role={u.role} />,
  },
  {
    key: 'Notifications',
    label: 'Notifications',
    short: 'NF',
    roles: ['officer', 'manager', 'admin', 'cashier'],
    element: (u) => <Notifications role={u.role} />,
  },
  {
    key: 'Audit',
    label: 'Audit Logs',
    short: 'AU',
    roles: ['auditor', 'admin', 'manager'],
    element: () => <Audit />,
  },
];

export default function App() {
  const [u, setU] = useState<User | null>(getStoredUser);
  const [v, setV] = useState('Dashboard');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [apiError, setApiError] = useState('');
  const [loginNotice, setLoginNotice] = useState('');
  const [updating, setUpdating] = useState(false);

  const handleInAppUpdate = async () => {
    setUpdating(true);
    try {
      await fetch(`${window.location.origin}/index.html?t=${Date.now()}`, {
        cache: 'no-store',
      });
    } catch {
      // Proceed with cache-busted navigation even if prefetch fails.
    }
    window.location.replace(`${window.location.origin}/?v=${Date.now()}`);
  };

  useEffect(() => {
    const onExpired = (event: Event) => {
      const detail = (event as CustomEvent<string | undefined>).detail;
      setApiError('');
      setLoginNotice(detail || 'Session expired. Please sign in again.');
      setV('Dashboard');
      setU(null);
    };
    const onApiError = (event: Event) =>
      setApiError((event as CustomEvent<string>).detail);
    window.addEventListener('auth:expired', onExpired);
    window.addEventListener('api:error', onApiError);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('auth:expired', onExpired);
      window.removeEventListener('api:error', onApiError);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!u) {
    return (
      <Login
        notice={loginNotice}
        onClearNotice={() => setLoginNotice('')}
        onOk={(user) => {
          setApiError('');
          setLoginNotice('');
          setV('Dashboard');
          setU(user);
        }}
      />
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(u.role));
  const activeItem = allowedNav.find((item) => item.key === v) || allowedNav[0];

  return (
    <div className="shell">
      {mobileNavOpen && (
        <div
          className="side-backdrop"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <nav
        className={`side ${collapsed ? 'collapsed' : ''} ${mobileNavOpen ? 'mobile-open' : ''}`}
        aria-label="Main"
      >
        <div className="side-brand">
          <BankLogo variant="compact" />
          {!collapsed && (
            <div className="side-brand-text">
              <div className="side-brand-name">{BANK_NAME}</div>
              <div className="side-brand-loc">{BANK_LOCATION}</div>
            </div>
          )}
          <button
            type="button"
            className="mobile-close-btn"
            aria-label="Close menu"
            onClick={() => setMobileNavOpen(false)}
          >
            ✕
          </button>
        </div>

        {!collapsed && (
          <>
            <div className="side-user">
              <strong>{u.name}</strong>
              <small>Role: {u.role}</small>
            </div>
            <div className="branch-pill" title={u.branch_name || 'Head Office, Bengaluru'}>
              ● {u.branch_name || 'Head Office, Bengaluru'}
            </div>
          </>
        )}

        <div className="side-nav">
          {allowedNav.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${activeItem.key === item.key ? 'on' : ''}`}
              title={item.label}
              onClick={() => {
                setV(item.key);
                setMobileNavOpen(false);
              }}
            >
              <span>{collapsed ? item.short : item.label}</span>
            </button>
          ))}
        </div>

        {!collapsed && (
          <div className="side-ai">
            <strong>Banking Assistant</strong>
            <div>Query live deposits, loans, or workflows.</div>
            <button type="button" onClick={() => setAiOpen(true)}>
              Open Assistant
            </button>
          </div>
        )}

        <button
          type="button"
          className="nav-item"
          style={{ marginTop: 8, opacity: 0.9 }}
          title="Sign out"
          onClick={async () => {
            try {
              await api('/auth/logout', 'POST');
            } catch {
              // Always clear local session even if the logout audit request fails.
            }
            sessionStorage.removeItem('t');
            sessionStorage.removeItem('u');
            setApiError('');
            setLoginNotice('');
            setV('Dashboard');
            setU(null);
          }}
        >
          <span>{collapsed ? 'OUT' : 'Sign out'}</span>
        </button>

        {!collapsed && <div className="side-footer-note">Powered by CoopSphere</div>}
      </nav>

      <main>
        {apiError && (
          <div className="err" role="alert">
            {apiError}{' '}
            <button type="button" className="btn sm" onClick={() => setApiError('')}>
              Dismiss
            </button>
          </div>
        )}

        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="collapse-btn"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? '»' : '«'}
            </button>
            <div className="topbar-title-wrap">
              <div className="header-bank-title">
                {BANK_NAME} · {BANK_LOCATION}
              </div>
              <div className="crumb">
                Banking Workspace &rsaquo; <b>{activeItem.label}</b>
              </div>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileNavOpen((o) => !o)}
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              title="Menu"
            >
              ☰
            </button>
            <button
              type="button"
              className="notif-btn"
              onClick={handleInAppUpdate}
              disabled={updating}
              title="Fetch latest app updates without reinstalling"
            >
              {updating ? 'Updating...' : '↻ Update'}
            </button>
            {allowedNav.some((item) => item.key === 'Notifications') && (
              <button
                type="button"
                className="notif-btn"
                onClick={() => setV('Notifications')}
                title="View Notifications"
              >
                Alerts
              </button>
            )}
            <input
              className="global-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const s = search.toLowerCase();
                  if (s.includes('loan')) setV('Loans');
                  else if (s.includes('acc')) setV('Accounts');
                  else if (s.includes('txn') || s.includes('dep') || s.includes('with')) setV('Transactions');
                  else if (s.includes('rep')) setV('Reports');
                  else if (s.includes('aud') && allowedNav.some((i) => i.key === 'Audit')) setV('Audit');
                  else setV('Members');
                }
              }}
              placeholder="Search module (Enter to jump)..."
            />
          </div>
        </header>

        {activeItem.element(u, setV)}
      </main>

      <AiChat open={aiOpen} setOpen={setAiOpen} />
    </div>
  );
}
