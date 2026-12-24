import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthModal from './components/AuthModal';
import ScoreboardCard from './components/ScoreboardCard';
import BallFeed from './components/BallFeed';

const TABS = ['Live', 'Predict', 'Chat', 'Ask AI'];
const DEMO_MATCH_ID = 'demo';

function mergeBallsBySeq(existing, incoming) {
  if (!incoming || incoming.length === 0) {
    return existing;
  }
  const map = new Map();
  for (const ball of existing) {
    map.set(ball.seq, ball);
  }
  for (const ball of incoming) {
    map.set(ball.seq, ball);
  }
  return Array.from(map.values()).sort((a, b) => a.seq - b.seq);
}

function AppShell() {
  const { user, loading: authLoading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('Live');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [scoreboard, setScoreboard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [lastSeq, setLastSeq] = useState(0);
  const [matchLoading, setMatchLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [matchError, setMatchError] = useState('');

  const loadInitialMatch = useCallback(async () => {
    setMatchLoading(true);
    setMatchError('');
    try {
      const [matchData, ballsData] = await Promise.all([
        apiRequest('/api/matches'),
        apiRequest(`/api/matches/${DEMO_MATCH_ID}/balls?since=0`)
      ]);

      const demo = (matchData.matches || []).find(
        (m) => m.matchId === DEMO_MATCH_ID
      );
      if (demo) {
        setScoreboard(demo.scoreboard);
      }

      const loadedBalls = ballsData.balls || [];
      setBalls(loadedBalls);

      const maxSeq = loadedBalls.reduce(
        (acc, ball) => (ball.seq > acc ? ball.seq : acc),
        demo ? demo.lastSeq || 0 : 0
      );
      setLastSeq(maxSeq);
    } catch (err) {
      setMatchError(err.message || 'Unable to load match data.');
    } finally {
      setMatchLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialMatch();
  }, [loadInitialMatch]);

  async function handleRefresh() {
    setRefreshing(true);
    setMatchError('');
    try {
      const [matchData, ballsData] = await Promise.all([
        apiRequest('/api/matches'),
        apiRequest(`/api/matches/${DEMO_MATCH_ID}/balls?since=${lastSeq}`)
      ]);

      const demo = (matchData.matches || []).find(
        (m) => m.matchId === DEMO_MATCH_ID
      );
      if (demo) {
        setScoreboard(demo.scoreboard);
      }

      const newBalls = ballsData.balls || [];
      if (newBalls.length > 0) {
        setBalls((prev) => mergeBallsBySeq(prev, newBalls));
        const newestSeq = newBalls[newBalls.length - 1].seq;
        setLastSeq((prev) => (newestSeq > prev ? newestSeq : prev));
      }
    } catch (err) {
      setMatchError(err.message || 'Unable to refresh match.');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSimulateBall() {
    setSimulating(true);
    setMatchError('');
    try {
      const data = await apiRequest(`/api/matches/${DEMO_MATCH_ID}/simulate`, {
        method: 'POST'
      });
      if (data.scoreboard) {
        setScoreboard(data.scoreboard);
      }
      if (data.ball) {
        setBalls((prev) => mergeBallsBySeq(prev, [data.ball]));
        setLastSeq((prev) => (data.ball.seq > prev ? data.ball.seq : prev));
      }
    } catch (err) {
      setMatchError(err.message || 'Unable to simulate ball.');
    } finally {
      setSimulating(false);
    }
  }

  const recentBalls = balls.slice(-6);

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
                <button type="button" className="header-btn" onClick={logout}>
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
          {activeTab === 'Live' ? (
            <>
              <div className="live-toolbar">
                <span className="live-toolbar__seq">
                  Synced up to <strong>#{lastSeq}</strong>
                </span>
                <div className="live-toolbar__actions">
                  {user && user.role === 'admin' && (
                    <button
                      type="button"
                      className="action-btn action-btn--admin"
                      onClick={handleSimulateBall}
                      disabled={simulating || matchLoading}
                    >
                      {simulating ? 'Simulating...' : 'Admin: Simulate Ball'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="action-btn"
                    onClick={handleRefresh}
                    disabled={refreshing || matchLoading}
                  >
                    {refreshing ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>
              </div>

              {matchError && !matchLoading && balls.length > 0 && (
                <div className="inline-error" role="alert">
                  {matchError}
                </div>
              )}

              {matchLoading ? (
                <section className="status-card">
                  <span className="card-eyebrow">Loading Match</span>
                  <p className="card-description">
                    Fetching live scoreboard and deliveries...
                  </p>
                </section>
              ) : (
                <ScoreboardCard
                  scoreboard={scoreboard}
                  recentBalls={recentBalls}
                />
              )}

              <BallFeed
                balls={balls}
                loading={matchLoading}
                error={!matchLoading && balls.length === 0 ? matchError : ''}
              />
            </>
          ) : (
            <section className="status-card" aria-live="polite">
              <span className="card-eyebrow">Upcoming Phase</span>
              <h2 className="card-title">{activeTab} Centre</h2>
              <p className="card-description">
                This tab will be wired up in an upcoming phase. Switch back to
                Live to follow the ball-by-ball scoreboard.
              </p>
            </section>
          )}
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
