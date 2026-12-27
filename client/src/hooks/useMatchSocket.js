import { useEffect, useRef, useState } from 'react';

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 5000;
const REPLAY_BANNER_MS = 4000;

// Manages a single WebSocket connection with sequence-based catch-up replay and backoff reconnects.
export function useMatchSocket({
  matchId,
  enabled,
  initialLastSeq = 0,
  onBall,
  onLeaderboard,
  onChat,
  onCommentary,
  onInningsSummary
}) {
  const [connectionStatus, setConnectionStatus] = useState(
    enabled ? 'connecting' : 'offline'
  );
  const [replayedCount, setReplayedCount] = useState(0);

  // Refs hold mutable connection state so updates never trigger accidental socket restarts.
  const lastSeqRef = useRef(initialLastSeq);
  const onBallRef = useRef(onBall);
  const onLeaderboardRef = useRef(onLeaderboard);
  const onChatRef = useRef(onChat);
  const onCommentaryRef = useRef(onCommentary);
  const onInningsSummaryRef = useRef(onInningsSummary);
  const hasConnectedOnceRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const sessionReplayCountRef = useRef(0);
  const replayTimerRef = useRef(null);

  useEffect(() => {
    onBallRef.current = onBall;
  }, [onBall]);

  useEffect(() => {
    onLeaderboardRef.current = onLeaderboard;
  }, [onLeaderboard]);

  useEffect(() => {
    onChatRef.current = onChat;
  }, [onChat]);

  useEffect(() => {
    onCommentaryRef.current = onCommentary;
  }, [onCommentary]);

  useEffect(() => {
    onInningsSummaryRef.current = onInningsSummary;
  }, [onInningsSummary]);

  // Keep lastSeqRef moving forward if initial HTTP load or admin actions see a newer seq.
  useEffect(() => {
    if (
      typeof initialLastSeq === 'number' &&
      initialLastSeq > lastSeqRef.current
    ) {
      lastSeqRef.current = initialLastSeq;
    }
  }, [initialLastSeq]);

  useEffect(() => {
    if (!enabled || !matchId) {
      setConnectionStatus('offline');
      return undefined;
    }

    let isCancelled = false;
    let activeSocket = null;
    let reconnectTimer = null;

    function clearReplayTimer() {
      if (replayTimerRef.current) {
        clearTimeout(replayTimerRef.current);
        replayTimerRef.current = null;
      }
    }

    function scheduleReplayClear() {
      clearReplayTimer();
      replayTimerRef.current = setTimeout(() => {
        setReplayedCount(0);
        replayTimerRef.current = null;
      }, REPLAY_BANNER_MS);
    }

    function connect() {
      if (isCancelled) {
        return;
      }

      setConnectionStatus(
        hasConnectedOnceRef.current ? 'reconnecting' : 'connecting'
      );

      // Build ws:// or wss:// from window.location so Vite dev proxy and Railway prod both work unchanged.
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = lastSeqRef.current;
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;

      const ws = new WebSocket(url);
      activeSocket = ws;

      ws.onopen = () => {
        if (isCancelled) {
          ws.close();
          return;
        }
        hasConnectedOnceRef.current = true;
        retryAttemptRef.current = 0;
        sessionReplayCountRef.current = 0;
        setConnectionStatus('live');
      };

      ws.onmessage = (event) => {
        if (isCancelled) {
          return;
        }

        let payload = null;
        try {
          payload = JSON.parse(event.data);
        } catch (err) {
          return;
        }

        if (payload.type === 'leaderboard') {
          if (onLeaderboardRef.current) {
            onLeaderboardRef.current(payload);
          }
          return;
        }

        if (payload.type === 'chat' && payload.message) {
          if (onChatRef.current) {
            onChatRef.current(payload);
          }
          return;
        }

        if (payload.type === 'commentary') {
          if (onCommentaryRef.current) {
            onCommentaryRef.current(payload);
          }
          return;
        }

        if (payload.type === 'innings_summary' && payload.summary) {
          if (onInningsSummaryRef.current) {
            onInningsSummaryRef.current(payload);
          }
          return;
        }

        if (payload.type !== 'ball' || !payload.ball) {
          return;
        }

        const seq =
          typeof payload.seq === 'number' ? payload.seq : payload.ball.seq;

        // Skip duplicates that already arrived via HTTP fetch, admin POST, or prior replay.
        if (typeof seq !== 'number' || seq <= lastSeqRef.current) {
          return;
        }

        lastSeqRef.current = seq;

        if (payload.replay) {
          sessionReplayCountRef.current += 1;
          setReplayedCount(sessionReplayCountRef.current);
          scheduleReplayClear();
        }

        if (onBallRef.current) {
          onBallRef.current(payload);
        }
      };

      ws.onerror = () => {
        // Close handler manages reconnect scheduling so retries are never duplicated.
      };

      ws.onclose = () => {
        if (isCancelled) {
          return;
        }

        setConnectionStatus('reconnecting');
        const delay = Math.min(
          MAX_BACKOFF_MS,
          BASE_BACKOFF_MS * Math.pow(2, retryAttemptRef.current)
        );
        retryAttemptRef.current += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    }

    connect();

    return () => {
      isCancelled = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      clearReplayTimer();
      if (activeSocket) {
        activeSocket.onclose = null;
        activeSocket.close();
      }
    };
  }, [matchId, enabled]);

  return {
    connectionStatus,
    replayedCount
  };
}
