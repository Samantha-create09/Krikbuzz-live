import { useEffect, useState } from 'react';
import { apiRequest } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthModal from './components/AuthModal';

const TABS = ['Live', 'Predict', 'Chat', 'Ask AI'];

function AppShell() {
  const { user, loading: authLoading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('Live');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [health, setHealth] = useState({
    status: 'loading',
    message: 'Checking backend...'
  });

  async function checkBackendHealth() {
    setHealth({ status: 'loading', message: 'Checking backend...' });
    try {
      const data = await apiRequest('/api/health');
      if (data && data.status === 'ok') {
        setHealth({ status: 'ok', message: 'Backend Connected' });
      } else {
        setHealth({ status: 'error', message: 'Unexpected health response' });
      }
    } catch (err) {
      setHealth({
        status: 'error',
        message: err.message || 'Backend unreachable'
      });
    }
  }

  useEffect(() => {
    checkBackendHealth();
  }, []);

  const badgeClass =
    health.status === 'ok'
      ? 'health-badge health-badge--ok'
      : health.status === 'loading'
        ? 'health-badge health-badge--loading'
        : 'health-badge health-badge--error';

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <header className="top-header">
          <div className="brand-group">
            <h1 className="brand-title">Krikbuzz Live</h1>
            <span className="live-pill">
              <span className="live-dot" aria-hidden="true" />
              Live
            </span>
          </div>

          <div className="header-auth">
            {authLoading ? null : user ? (
              <div className="user-bar">
                <span className="user-name" title={user.name}>
                  {user.name}
                </span>
                <span
                  className={
                    user.role === 'admin'
                      ? 'role-pill role-pill--admin'
                      : 'role-pill role-pill--fan'
                  }
                >
                  {user.role.toUpperCase()}
                </span>
                <button
                  type="button"
                  className="header-btn"
                  onClick={logout}
                >
                  Log Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="header-btn header-btn--primary"
                onClick={() => setAuthModalOpen(true)}
              >
                Log In
              </button>
            )}
          </div>
        </header>

        <main className="main-content">
          <section className="status-card" aria-live="polite">
            <span className="card-eyebrow">Phase 2 · Auth &amp; Roles</span>
            <h2 className="card-title">{activeTab} Centre</h2>
            <p className="card-description">
              Mobile-first cricket match centre shell is ready. Match feeds,
              predictions, chat, and AI insights will plug into this layout in
              upcoming phases.
            </p>

            <div className="health-row">
              <span className="health-label">API Health (/api/health)</span>
              <span className={badgeClass}>{health.message}</span>
            </div>

            <div className="health-row">
              <span className="health-label">Account Status</span>
              <span
                className={
                  user
                    ? 'health-badge health-badge--ok'
                    : 'health-badge health-badge--neutral'
                }
              >
                {authLoading
                  ? 'Restoring session...'
                  : user
                    ? `${user.email} (${user.role})`
                    : 'Not logged in'}
              </span>
            </div>

            {health.status === 'error' && (
              <button
                type="button"
                className="retry-button"
                onClick={checkBackendHealth}
              >
                Retry Connection
              </button>
            )}
          </section>
        </main>

        <nav className="bottom-nav" aria-label="Primary navigation">
          {TABS.map((tab) => {
            const isActive = tab === activeTab;
            return (
              <button
                key={tab}
                type="button"
                className={isActive ? 'nav-tab nav-tab--active' : 'nav-tab'}
                onClick={() => setActiveTab(tab)}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="nav-indicator" aria-hidden="true" />
                <span>{tab}</span>
              </button>
            );
          })}
        </nav>

        <AuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;
