const { WebSocket, WebSocketServer } = require('ws');
const Match = require('../models/Match');
const Ball = require('../models/Ball');
const matchEvents = require('../services/matchEvents');

// Track clients per matchId so broadcasts only fan out to sockets watching that match.
const rooms = new Map();
let activeWss = null;
let ballListener = null;
let leaderboardListener = null;
let chatListener = null;
let commentaryListener = null;
let inningsSummaryListener = null;

function addClientToRoom(client) {
  let room = rooms.get(client.matchId);
  if (!room) {
    room = new Set();
    rooms.set(client.matchId, room);
  }
  room.add(client);
}

function removeClientFromRoom(client) {
  const room = rooms.get(client.matchId);
  if (!room) {
    return;
  }
  room.delete(client);
  if (room.size === 0) {
    rooms.delete(client.matchId);
  }
}

function safeSend(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  try {
    ws.send(typeof data === 'string' ? data : JSON.stringify(data));
    return true;
  } catch (err) {
    console.error('WebSocket send error:', err.message);
    return false;
  }
}

function sendErrorAndClose(ws, message) {
  safeSend(ws, { type: 'error', error: message });
  try {
    ws.close(1008, message);
  } catch (err) {
    // Ignore close errors if the socket is already tearing down.
  }
}

function parseConnectionParams(urlString) {
  const parsed = new URL(urlString || '/ws', 'http://localhost');
  const rawMatchId = parsed.searchParams.get('matchId');
  const matchId = rawMatchId && rawMatchId.trim() ? rawMatchId.trim() : 'demo';

  const rawSince = parsed.searchParams.get('since');
  if (rawSince === null || rawSince.trim() === '') {
    return { matchId, hasSince: false, since: null, error: null };
  }

  const trimmedSince = rawSince.trim();
  if (!/^\d+$/.test(trimmedSince)) {
    return {
      matchId,
      hasSince: true,
      since: null,
      error: 'Invalid since parameter'
    };
  }

  const since = Number(trimmedSince);
  if (!Number.isSafeInteger(since) || since < 0) {
    return {
      matchId,
      hasSince: true,
      since: null,
      error: 'Invalid since parameter'
    };
  }

  return { matchId, hasSince: true, since, error: null };
}

function handleLiveBall({ matchId, ball, scoreboard }) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) {
    return;
  }

  // Build and serialize the broadcast payload once so 50+ clients share a single JSON.stringify cost.
  const payload = {
    type: 'ball',
    seq: ball.seq,
    matchId,
    replay: false,
    ball,
    scoreboard
  };
  const serialized = JSON.stringify(payload);

  for (const client of room) {
    // Clients still streaming historical replay from MongoDB buffer live balls to avoid gaps or out-of-order sends.
    if (client.isReplaying) {
      client.pendingQueue.push(payload);
      continue;
    }

    if (client.ws.readyState === WebSocket.OPEN && ball.seq > client.lastSentSeq) {
      if (safeSend(client.ws, serialized)) {
        client.lastSentSeq = ball.seq;
      }
    }
  }
}

function handleLeaderboardUpdate({
  matchId,
  innings,
  over,
  actualRuns,
  actualBucket,
  leaderboard
}) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) {
    return;
  }

  // Serialize once for all connected fans in this match room; replaying clients
  // load fresh standings via REST on startup.
  const serialized = JSON.stringify({
    type: 'leaderboard',
    matchId,
    innings,
    over,
    actualRuns,
    actualBucket,
    leaderboard
  });

  for (const client of room) {
    if (!client.isReplaying && client.ws.readyState === WebSocket.OPEN) {
      safeSend(client.ws, serialized);
    }
  }
}

function handleChatMessage({ matchId, message }) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) {
    return;
  }

  // Serialize once for all connected sockets in the match room.
  const serialized = JSON.stringify({
    type: 'chat',
    matchId,
    message
  });

  for (const client of room) {
    if (!client.isReplaying && client.ws.readyState === WebSocket.OPEN) {
      safeSend(client.ws, serialized);
    }
  }
}

function handleCommentaryUpdate({ matchId, seq, commentary, source }) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) {
    return;
  }

  const serialized = JSON.stringify({
    type: 'commentary',
    matchId,
    seq,
    commentary,
    source
  });

  for (const client of room) {
    if (!client.isReplaying && client.ws.readyState === WebSocket.OPEN) {
      safeSend(client.ws, serialized);
    }
  }
}

function handleInningsSummary({ matchId, summary }) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) {
    return;
  }

  const serialized = JSON.stringify({
    type: 'innings_summary',
    matchId,
    summary
  });

  for (const client of room) {
    if (!client.isReplaying && client.ws.readyState === WebSocket.OPEN) {
      safeSend(client.ws, serialized);
    }
  }
}

function attachWebSocketHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  activeWss = wss;

  // Replace any prior listeners so attaching the hub never duplicates broadcasts.
  if (ballListener) {
    matchEvents.off('ball', ballListener);
  }
  ballListener = handleLiveBall;
  matchEvents.on('ball', ballListener);

  if (leaderboardListener) {
    matchEvents.off('leaderboardUpdate', leaderboardListener);
  }
  leaderboardListener = handleLeaderboardUpdate;
  matchEvents.on('leaderboardUpdate', leaderboardListener);

  if (chatListener) {
    matchEvents.off('chat', chatListener);
  }
  chatListener = handleChatMessage;
  matchEvents.on('chat', chatListener);

  if (commentaryListener) {
    matchEvents.off('commentaryUpdate', commentaryListener);
  }
  commentaryListener = handleCommentaryUpdate;
  matchEvents.on('commentaryUpdate', commentaryListener);

  if (inningsSummaryListener) {
    matchEvents.off('inningsSummary', inningsSummaryListener);
  }
  inningsSummaryListener = handleInningsSummary;
  matchEvents.on('inningsSummary', inningsSummaryListener);

  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
    if (ballListener) {
      matchEvents.off('ball', ballListener);
      ballListener = null;
    }
    if (leaderboardListener) {
      matchEvents.off('leaderboardUpdate', leaderboardListener);
      leaderboardListener = null;
    }
    if (chatListener) {
      matchEvents.off('chat', chatListener);
      chatListener = null;
    }
    if (commentaryListener) {
      matchEvents.off('commentaryUpdate', commentaryListener);
      commentaryListener = null;
    }
    if (inningsSummaryListener) {
      matchEvents.off('inningsSummary', inningsSummaryListener);
      inningsSummaryListener = null;
    }
    rooms.clear();
    activeWss = null;
  });

  wss.on('connection', async (ws, req) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const { matchId, hasSince, since, error } = parseConnectionParams(req.url);
    if (error) {
      sendErrorAndClose(ws, error);
      return;
    }

    let matchExists = false;
    try {
      const match = await Match.findOne({ matchId }).select('matchId').lean();
      matchExists = Boolean(match);
    } catch (err) {
      console.error('WebSocket match lookup error:', err.message);
      sendErrorAndClose(ws, 'Unable to verify match');
      return;
    }

    if (!matchExists) {
      sendErrorAndClose(ws, 'Match not found');
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const client = {
      ws,
      matchId,
      isReplaying: hasSince,
      pendingQueue: [],
      lastSentSeq: hasSince ? since : 0
    };

    // Register before querying Ball.find so live deliveries arriving mid-replay are captured in pendingQueue.
    addClientToRoom(client);

    const cleanup = () => {
      removeClientFromRoom(client);
    };

    ws.on('close', cleanup);
    ws.on('error', (err) => {
      console.error('WebSocket error:', err.message);
      cleanup();
    });

    console.log(
      `WebSocket client connected to /ws (matchId=${matchId}${hasSince ? `, since=${since}` : ''})`
    );

    safeSend(ws, {
      type: 'connected',
      matchId,
      message: 'Krikbuzz WS ready'
    });

    if (!hasSince) {
      return;
    }

    try {
      const missedBalls = await Ball.find({
        matchId,
        seq: { $gt: since }
      })
        .sort({ seq: 1 })
        .lean();

      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) {
          return;
        }
        if (ball.seq > client.lastSentSeq) {
          const sent = safeSend(ws, {
            type: 'ball',
            seq: ball.seq,
            matchId,
            replay: true,
            ball,
            scoreboard: ball.scoreboard
          });
          if (sent) {
            client.lastSentSeq = ball.seq;
          }
        }
      }

      // Drain buffered live balls after DB replay, skipping any seq already sent from MongoDB.
      while (client.pendingQueue.length > 0) {
        if (ws.readyState !== WebSocket.OPEN) {
          return;
        }
        const item = client.pendingQueue.shift();
        if (item.seq > client.lastSentSeq) {
          if (safeSend(ws, item)) {
            client.lastSentSeq = item.seq;
          }
        }
      }
    } catch (err) {
      console.error('WebSocket replay error:', err.message);
      sendErrorAndClose(ws, 'Replay failed');
      return;
    } finally {
      client.isReplaying = false;
      client.pendingQueue = [];
    }
  });

  return wss;
}

function getHubStats() {
  const roomCounts = {};
  let totalClients = 0;

  for (const [matchId, clientSet] of rooms.entries()) {
    roomCounts[matchId] = clientSet.size;
    totalClients += clientSet.size;
  }

  return {
    totalClients: activeWss ? totalClients : 0,
    rooms: roomCounts
  };
}

function getRoomClientCount(matchId) {
  const room = rooms.get(matchId);
  return activeWss && room ? room.size : 0;
}

module.exports = {
  attachWebSocketHub,
  getHubStats,
  getRoomClientCount
};
