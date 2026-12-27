import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useMatchSocket } from './hooks/useMatchSocket';
import {
  isNotificationSupported,
  getWicketAlertsPreference,
  setWicketAlertsPreference,
  requestWicketAlertPermission,
  sendWicketNotification
} from './utils/notifications';
import AuthModal from './components/AuthModal';
import ScoreboardCard from './components/ScoreboardCard';
import BallFeed from './components/BallFeed';
import PredictionsPanel from './components/PredictionsPanel';
import ChatPanel from './components/ChatPanel';
import InningsSummaryCard from './components/InningsSummaryCard';
import AskMatchPanel from './components/AskMatchPanel';

const TABS = ['Live', 'Predict', 'Chat', 'Ask AI'];
const DEMO_MATCH_ID = 'demo';
const MAX_VISIBLE_BALLS = 60;
const MAX_VISIBLE_CHAT = 80;
const OFFLINE_CACHE_KEY = 'krikbuzz_offline_cache';

function formatSavedTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function readOfflineCache() {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.scoreboard ? parsed : null;
  } catch (err) {
    return null;
  }
}

function writeOfflineCache(snapshot) {
  try {
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(snapshot));
  } catch (err) {
    // Ignore storage quota errors in restricted/private browser contexts.
  }
}

// Deduplicate chat messages by id because senders receive both the POST 201 response and the WS broadcast.
function mergeChatMessages(existing, incoming) {
  if (!incoming || incoming.length === 0) {
    return existing;
  }
  const map = new Map();
  for (const msg of existing) {
    map.set(msg.id, msg);
  }
  for (const msg of incoming) {
    map.set(msg.id, msg);
  }
  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
  );
  return merged.length > MAX_VISIBLE_CHAT
    ? merged.slice(-MAX_VISIBLE_CHAT)
    : merged;
}

// Merge incoming balls with deduplication by monotonic seq and cap UI history for fast rendering.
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
  const sorted = Array.from(map.values()).sort((a, b) => a.seq - b.seq);
  return sorted.length > MAX_VISIBLE_BALLS
    ? sorted.slice(-MAX_VISIBLE_BALLS)
    : sorted;
}

function getHeaderStatusMeta(status) {
  if (status === 'live') {
    return { label: 'Live', pillClass: 'live-pill live-pill--live' };
  }
  if (status === 'reconnecting' || status === 'connecting') {
    return {
      label: status === 'connecting' ? 'Connecting' : 'Reconnecting',
      pillClass: 'live-pill live-pill--reconnecting'
    };
  }
  return { label: 'Offline', pillClass: 'live-pill live-pill--offline' };
}

function getToolbarStatusText(status) {
  if (status === 'live') {
    return 'Live · Auto-synced';
  }
  if (status === 'offline') {
    return 'Paused offline';
  }
  return 'Reconnecting...';
}

function getTeamStripClass(teamName) {
  const normalized = (teamName || '').toLowerCase();
  if (normalized.includes('ind')) {
    return 'mini-score-strip mini-score-strip--ind';
  }
  if (normalized.includes('aus')) {
    return 'mini-score-strip mini-score-strip--aus';
  }
  return 'mini-score-strip';
}

function getTeamBadgeClass(teamName) {
  const normalized = (teamName || '').toLowerCase();
  if (normalized.includes('ind')) return 'strip-team-badge strip-team-badge--ind';
  if (normalized.includes('aus')) return 'strip-team-badge strip-team-badge--aus';
  return 'strip-team-badge';
}

function NavIcon({ tab }) {
  if (tab === 'Live') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="2.2" />
        <path d="M16.24 7.76a6 6 0 0 1 0 8.49" />
        <path d="M7.76 16.24a6 6 0 0 1 0-8.49" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        <path d="M4.93 19.07a10 10 0 0 1 0-14.14" />
      </svg>
    );
  }
  if (tab === 'Predict') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  if (tab === 'Chat') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" />
    </svg>
  );
}

function BellIcon({ active }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      {active && <path d="M4.2 4.2A11 11 0 0 0 2 10" />}
      {active && <path d="M19.8 4.2A11 11 0 0 1 22 10" />}
    </svg>
  );
}

function AppShell() {
  const { user, loading: authLoading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('Live');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [scoreboard, setScoreboard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [lastSeq, setLastSeq] = useState(0);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [matchLoading, setMatchLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [matchError, setMatchError] = useState('');

  const [isBrowserOffline, setIsBrowserOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [offlineSavedAt, setOfflineSavedAt] = useState(null);

  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(() =>
    getWicketAlertsPreference()
  );
  const [alertStatusNote, setAlertStatusNote] = useState('');
  const [wicketToast, setWicketToast] = useState(null);
  const wicketAlertsRef = useRef(wicketAlertsEnabled);
  const wicketToastTimerRef = useRef(null);
  const tabRefs = useRef([]);

  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [lastScoredInfo, setLastScoredInfo] = useState(null);

  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [summaries, setSummaries] = useState([]);

  useEffect(() => {
    wicketAlertsRef.current = wicketAlertsEnabled;
  }, [wicketAlertsEnabled]);

  useEffect(() => {
    function handleOnline() {
      setIsBrowserOffline(false);
      setUsingCachedData(false);
    }
    function handleOffline() {
      setIsBrowserOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (wicketToastTimerRef.current) {
        clearTimeout(wicketToastTimerRef.current);
      }
    };
  }, []);

  // Persist the latest match snapshot locally so the PWA stays readable when offline.
  useEffect(() => {
    if (!scoreboard) return;
    const savedAt = Date.now();
    writeOfflineCache({
      scoreboard,
      balls: balls.slice(-20),
      summaries,
      savedAt
    });
    if (!usingCachedData && !isBrowserOffline) {
      setOfflineSavedAt(savedAt);
    }
  }, [scoreboard, balls, summaries, usingCachedData, isBrowserOffline]);

  const showWicketBanner = useCallback((ball, nextScoreboard) => {
    const outBatter = ball.dismissedBatter || ball.batter || 'Batter';
    const scoreText = nextScoreboard
      ? `${nextScoreboard.battingTeam} ${nextScoreboard.runs}/${nextScoreboard.wickets}`
      : '';

    setWicketToast({
      title: `WICKET! ${outBatter} OUT!`,
      body: `${ball.wicketType || 'Out'} by ${ball.bowler}${scoreText ? ` · ${scoreText}` : ''}`
    });

    if (wicketToastTimerRef.current) {
      clearTimeout(wicketToastTimerRef.current);
    }
    wicketToastTimerRef.current = setTimeout(() => {
      setWicketToast(null);
      wicketToastTimerRef.current = null;
    }, 5000);
  }, []);

  const refreshMatchScoreboard = useCallback(async () => {
    try {
      const matchData = await apiRequest('/api/matches');
      const demo = (matchData.matches || []).find(
        (m) => m.matchId === DEMO_MATCH_ID
      );
      if (demo && demo.scoreboard) {
        setScoreboard(demo.scoreboard);
      }
    } catch (err) {
      // Keep the current scoreboard if the background metadata sync fails.
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/matches/${DEMO_MATCH_ID}/leaderboard`);
      setLeaderboard(data.leaderboard || []);
    } catch (err) {
      // Preserve existing standings if a background fetch fails.
    }
  }, []);

  const loadChatMessages = useCallback(async () => {
    setChatLoading(true);
    try {
      const data = await apiRequest(`/api/matches/${DEMO_MATCH_ID}/chat`);
      setChatMessages(mergeChatMessages([], data.messages || []));
    } catch (err) {
      // Preserve existing chat view if history fails to load.
    } finally {
      setChatLoading(false);
    }
  }, []);

  const loadSummaries = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/matches/${DEMO_MATCH_ID}/summaries`);
      setSummaries(data.summaries || []);
    } catch (err) {
      // Preserve existing summaries if background load fails.
    }
  }, []);

  const loadMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const data = await apiRequest(
        `/api/matches/${DEMO_MATCH_ID}/predictions/me`
      );
      setMyPredictions(data.predictions || []);
    } catch (err) {
      // Preserve existing list if a background fetch fails.
    }
  }, [user]);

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
      const maxSeq = loadedBalls.reduce(
        (acc, ball) => (ball.seq > acc ? ball.seq : acc),
        demo ? demo.lastSeq || 0 : 0
      );

      setBalls(loadedBalls.slice(-MAX_VISIBLE_BALLS));
      setLastSeq(maxSeq);
      setUsingCachedData(false);
      setInitialLoaded(true);
    } catch (err) {
      const cached = readOfflineCache();
      if (cached) {
        setScoreboard(cached.scoreboard);
        setBalls(cached.balls || []);
        setSummaries(cached.summaries || []);
        setOfflineSavedAt(cached.savedAt || null);
        setUsingCachedData(true);
        setInitialLoaded(true);
      } else {
        setMatchError(err.message || 'Unable to load match data.');
      }
    } finally {
      setMatchLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialMatch();
    loadLeaderboard();
    loadChatMessages();
    loadSummaries();
  }, [loadInitialMatch, loadLeaderboard, loadChatMessages, loadSummaries]);

  useEffect(() => {
    loadMyPredictions();
  }, [loadMyPredictions]);

  const handleSocketBall = useCallback(
    (payload) => {
      const incomingBall = payload.ball;
      const incomingSeq =
        typeof payload.seq === 'number' ? payload.seq : incomingBall.seq;

      setBalls((prev) => mergeBallsBySeq(prev, [incomingBall]));
      setLastSeq((prev) => (incomingSeq > prev ? incomingSeq : prev));

      if (payload.scoreboard) {
        // Merge so partial historical replay snapshots never wipe out title, matchRound, or player names.
        setScoreboard((prev) =>
          prev ? { ...prev, ...payload.scoreboard } : payload.scoreboard
        );
      }

      // Only trigger live wicket banners and browser notifications for real-time balls, not replay history.
      if (!payload.replay && incomingBall.isWicket) {
        showWicketBanner(incomingBall, payload.scoreboard);
        if (wicketAlertsRef.current) {
          void sendWicketNotification(incomingBall, payload.scoreboard);
        }
      }
    },
    [showWicketBanner]
  );

  // Push fresh standings and update the signed-in fan's own pending rows right when an over finishes.
  const handleSocketLeaderboard = useCallback(
    (payload) => {
      if (Array.isArray(payload.leaderboard)) {
        setLeaderboard(payload.leaderboard);
      }
      if (payload.innings && payload.over) {
        setLastScoredInfo({
          innings: payload.innings,
          over: payload.over,
          actualRuns: payload.actualRuns,
          actualBucket: payload.actualBucket
        });
      }
      if (user) {
        loadMyPredictions();
      }
    },
    [user, loadMyPredictions]
  );

  const handleSocketChat = useCallback((payload) => {
    if (payload.message) {
      setChatMessages((prev) => mergeChatMessages(prev, [payload.message]));
    }
  }, []);

  // Upgrade a ball's fallback commentary in place when async AI commentary arrives.
  const handleSocketCommentary = useCallback((payload) => {
    if (typeof payload.seq !== 'number' || !payload.commentary) {
      return;
    }
    setBalls((prev) =>
      prev.map((ball) =>
        ball.seq === payload.seq
          ? {
              ...ball,
              commentary: payload.commentary,
              commentarySource: payload.source || 'ai'
            }
          : ball
      )
    );
  }, []);

  const handleSocketInningsSummary = useCallback((payload) => {
    const incoming = payload.summary;
    if (!incoming || !incoming.id) {
      return;
    }
    setSummaries((prev) => {
      const filtered = prev.filter((item) => item.id !== incoming.id);
      return [incoming, ...filtered].slice(0, 4);
    });
  }, []);

  const { connectionStatus, replayedCount } = useMatchSocket({
    matchId: DEMO_MATCH_ID,
    enabled: initialLoaded && !simulatedOffline && !isBrowserOffline,
    initialLastSeq: lastSeq,
    onBall: handleSocketBall,
    onLeaderboard: handleSocketLeaderboard,
    onChat: handleSocketChat,
    onCommentary: handleSocketCommentary,
    onInningsSummary: handleSocketInningsSummary
  });

  // After replaying missed balls across an innings break or new round, sync full player/title metadata.
  useEffect(() => {
    if (replayedCount > 0) {
      refreshMatchScoreboard();
      loadLeaderboard();
      if (user) {
        loadMyPredictions();
      }
    }
  }, [
    replayedCount,
    refreshMatchScoreboard,
    loadLeaderboard,
    loadMyPredictions,
    user
  ]);

  async function handleToggleWicketAlerts() {
    setAlertStatusNote('');
    if (!isNotificationSupported()) {
      setAlertStatusNote('Browser notifications are not supported here.');
      return;
    }

    if (wicketAlertsEnabled) {
      setWicketAlertsPreference(false);
      setWicketAlertsEnabled(false);
      return;
    }

    const result = await requestWicketAlertPermission();
    if (result === 'granted') {
      setWicketAlertsEnabled(true);
    } else if (result === 'denied') {
      setWicketAlertsEnabled(false);
      setAlertStatusNote('Notifications blocked in browser settings.');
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

  function handlePredictionCreated(prediction) {
    setMyPredictions((prev) => [prediction, ...prev]);
    loadLeaderboard();
  }

  function handleChatMessageSent(message) {
    setChatMessages((prev) => mergeChatMessages(prev, [message]));
  }

  function handleTabKeyDown(event, index) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + step + TABS.length) % TABS.length;
    setActiveTab(TABS[nextIndex]);
    if (tabRefs.current[nextIndex]) {
      tabRefs.current[nextIndex].focus();
    }
  }

  const effectiveStatus =
    simulatedOffline || isBrowserOffline ? 'offline' : connectionStatus;
  const showOfflineBanner =
    (isBrowserOffline || usingCachedData) && Boolean(scoreboard);
  const recentBalls = balls.slice(-6);
  const statusMeta = getHeaderStatusMeta(effectiveStatus);

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <header className="top-header">
          <div className="brand-group">
            <h1 className="brand-title">Krikbuzz Live</h1>
            <span className={statusMeta.pillClass} aria-live="polite">
              <span className="live-dot" aria-hidden="true" />
              {statusMeta.label}
            </span>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className={
                wicketAlertsEnabled
                  ? 'header-alert-btn header-alert-btn--on'
                  : 'header-alert-btn'
              }
              onClick={handleToggleWicketAlerts}
              aria-pressed={wicketAlertsEnabled}
              title={
                wicketAlertsEnabled
                  ? 'Disable wicket push notifications'
                  : 'Enable wicket push notifications'
              }
            >
              <BellIcon active={wicketAlertsEnabled} />
              <span>{wicketAlertsEnabled ? 'Alerts On' : 'Wicket Alerts'}</span>
            </button>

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
          </div>
        </header>

        <main className="main-content" id={`panel-${activeTab}`} role="tabpanel">
          {showOfflineBanner && (
            <div className="offline-banner" role="status" aria-live="polite">
              Offline Mode · Showing cached scorecard
              {offlineSavedAt ? ` (saved at ${formatSavedTime(offlineSavedAt)})` : ''}
            </div>
          )}

          {alertStatusNote && (
            <div className="offline-banner" role="status" aria-live="polite">
              {alertStatusNote}
            </div>
          )}

          {wicketToast && (
            <div className="wicket-toast" role="alert" aria-live="polite">
              <strong>{wicketToast.title}</strong>
              <span>{wicketToast.body}</span>
            </div>
          )}

          {activeTab === 'Live' ? (
            <>
              <div className="live-toolbar">
                <span className="live-toolbar__seq">
                  {getToolbarStatusText(effectiveStatus)}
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
                    className={
                      simulatedOffline
                        ? 'action-btn action-btn--reconnect'
                        : 'action-btn'
                    }
                    onClick={() => setSimulatedOffline((prev) => !prev)}
                    disabled={matchLoading || !initialLoaded || isBrowserOffline}
                  >
                    {simulatedOffline ? 'Reconnect Now' : 'Simulate Offline'}
                  </button>
                </div>
              </div>

              {replayedCount > 0 && (
                <div className="catchup-banner" role="status" aria-live="polite">
                  Caught up {replayedCount} missed ball
                  {replayedCount === 1 ? '' : 's'} without skipping a delivery
                </div>
              )}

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

              {!matchLoading && summaries.length > 0 && (
                <InningsSummaryCard summaries={summaries} />
              )}

              <BallFeed
                balls={balls}
                loading={matchLoading}
                error={!matchLoading && balls.length === 0 ? matchError : ''}
              />
            </>
          ) : activeTab === 'Predict' ? (
            <>
              {scoreboard && (
                <div
                  className={getTeamStripClass(scoreboard.battingTeam)}
                  aria-label="Current match score"
                >
                  <div className="mini-score-strip__teams">
                    <span className={getTeamBadgeClass(scoreboard.battingTeam)}>
                      {scoreboard.battingTeam.toLowerCase().includes('ind')
                        ? 'IND'
                        : scoreboard.battingTeam.toLowerCase().includes('aus')
                          ? 'AUS'
                          : scoreboard.battingTeam.slice(0, 3).toUpperCase()}
                    </span>
                    <strong>{scoreboard.battingTeam}</strong>{' '}
                    <span className="mini-score-strip__score">
                      {scoreboard.runs}/{scoreboard.wickets}
                    </span>{' '}
                    <span className="mini-score-strip__overs">
                      ({scoreboard.overs}/{scoreboard.oversPerInnings || 5} ov)
                    </span>
                  </div>
                  <span className="mini-score-strip__tag">
                    Inn {scoreboard.innings} · Rd {scoreboard.matchRound}
                  </span>
                </div>
              )}

              <PredictionsPanel
                matchId={DEMO_MATCH_ID}
                scoreboard={scoreboard}
                balls={balls}
                user={user}
                leaderboard={leaderboard}
                myPredictions={myPredictions}
                lastScoredInfo={lastScoredInfo}
                onPredictionCreated={handlePredictionCreated}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </>
          ) : activeTab === 'Chat' ? (
            <>
              {scoreboard && (
                <div
                  className={getTeamStripClass(scoreboard.battingTeam)}
                  aria-label="Current match score"
                >
                  <div className="mini-score-strip__teams">
                    <span className={getTeamBadgeClass(scoreboard.battingTeam)}>
                      {scoreboard.battingTeam.toLowerCase().includes('ind')
                        ? 'IND'
                        : scoreboard.battingTeam.toLowerCase().includes('aus')
                          ? 'AUS'
                          : scoreboard.battingTeam.slice(0, 3).toUpperCase()}
                    </span>
                    <strong>{scoreboard.battingTeam}</strong>{' '}
                    <span className="mini-score-strip__score">
                      {scoreboard.runs}/{scoreboard.wickets}
                    </span>{' '}
                    <span className="mini-score-strip__overs">
                      ({scoreboard.overs}/{scoreboard.oversPerInnings || 5} ov)
                    </span>
                  </div>
                  <span className="mini-score-strip__tag">
                    Inn {scoreboard.innings} · Rd {scoreboard.matchRound}
                  </span>
                </div>
              )}

              <ChatPanel
                matchId={DEMO_MATCH_ID}
                messages={chatMessages}
                loading={chatLoading}
                user={user}
                onMessageSent={handleChatMessageSent}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </>
          ) : (
            <>
              {scoreboard && (
                <div
                  className={getTeamStripClass(scoreboard.battingTeam)}
                  aria-label="Current match score"
                >
                  <div className="mini-score-strip__teams">
                    <span className={getTeamBadgeClass(scoreboard.battingTeam)}>
                      {scoreboard.battingTeam.toLowerCase().includes('ind')
                        ? 'IND'
                        : scoreboard.battingTeam.toLowerCase().includes('aus')
                          ? 'AUS'
                          : scoreboard.battingTeam.slice(0, 3).toUpperCase()}
                    </span>
                    <strong>{scoreboard.battingTeam}</strong>{' '}
                    <span className="mini-score-strip__score">
                      {scoreboard.runs}/{scoreboard.wickets}
                    </span>{' '}
                    <span className="mini-score-strip__overs">
                      ({scoreboard.overs}/{scoreboard.oversPerInnings || 5} ov)
                    </span>
                  </div>
                  <span className="mini-score-strip__tag">
                    Inn {scoreboard.innings} · Rd {scoreboard.matchRound}
                  </span>
                </div>
              )}

              <AskMatchPanel matchId={DEMO_MATCH_ID} />
            </>
          )}
        </main>

        <nav
          className="bottom-nav"
          role="tablist"
          aria-label="Primary navigation"
        >
          {TABS.map((tab, index) => {
            const isActive = tab === activeTab;
            return (
              <button
                key={tab}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`panel-${tab}`}
                tabIndex={isActive ? 0 : -1}
                className={isActive ? 'nav-tab nav-tab--active' : 'nav-tab'}
                onClick={() => setActiveTab(tab)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
              >
                <span className="nav-indicator" aria-hidden="true" />
                <NavIcon tab={tab} />
                <span className="nav-label">{tab}</span>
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
