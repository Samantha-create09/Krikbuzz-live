const { EventEmitter } = require('events');
const Redis = require('ioredis');
const matchEvents = require('./matchEvents');

const REALTIME_CHANNEL = 'krikbuzz:realtime';
const BRIDGED_EVENTS = [
  'ball',
  'leaderboardUpdate',
  'chat',
  'commentaryUpdate',
  'inningsSummary'
];

const localEmitter = new EventEmitter();
localEmitter.setMaxListeners(50);

let busMode = 'local';
let pubClient = null;
let subClient = null;
let redisConnected = false;
const bridgeHandlers = [];

function createRedisClient(redisUrl, roleLabel) {
  const isTls = redisUrl.startsWith('rediss://');
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: false,
    lazyConnect: true,
    retryStrategy(times) {
      return Math.min(times * 500, 3000);
    },
    ...(isTls ? { tls: {} } : {})
  });

  // Always attach an error listener so temporary Redis hiccups never crash the Node process.
  client.on('error', (err) => {
    console.warn(`Redis ${roleLabel} error:`, err.message);
  });

  return client;
}

function bindMatchEventsBridge() {
  if (bridgeHandlers.length > 0) {
    return;
  }

  for (const eventType of BRIDGED_EVENTS) {
    const handler = (payload) => {
      publishRealtimeEvent(eventType, payload);
    };
    matchEvents.on(eventType, handler);
    bridgeHandlers.push({ eventType, handler });
  }
}

function unbindMatchEventsBridge() {
  for (const { eventType, handler } of bridgeHandlers) {
    matchEvents.off(eventType, handler);
  }
  bridgeHandlers.length = 0;
}

// Connects two dedicated Redis clients (one publisher, one subscriber) because once a Redis
// socket enters SUBSCRIBE mode it can no longer run regular commands like PUBLISH.
// Falls back cleanly to an in-memory local bus when REDIS_URL is unset or unreachable.
async function initRealtimeBus() {
  bindMatchEventsBridge();

  const redisUrl = process.env.REDIS_URL && process.env.REDIS_URL.trim();
  if (!redisUrl) {
    busMode = 'local';
    redisConnected = false;
    console.log('Realtime bus running in local mode (REDIS_URL not set)');
    return getBusStatus();
  }

  try {
    pubClient = createRedisClient(redisUrl, 'pub');
    subClient = createRedisClient(redisUrl, 'sub');

    pubClient.on('ready', () => {
      redisConnected = true;
    });
    pubClient.on('close', () => {
      if (busMode === 'redis') {
        redisConnected = false;
      }
    });

    await Promise.all([pubClient.connect(), subClient.connect()]);
    await subClient.subscribe(REALTIME_CHANNEL);

    subClient.on('message', (channel, rawMessage) => {
      if (channel !== REALTIME_CHANNEL) {
        return;
      }
      try {
        const parsed = JSON.parse(rawMessage);
        if (parsed && typeof parsed.eventType === 'string') {
          localEmitter.emit('event', parsed.eventType, parsed.payload);
        }
      } catch (err) {
        console.warn('Realtime bus received invalid JSON:', err.message);
      }
    });

    busMode = 'redis';
    redisConnected = true;
    console.log(`Realtime bus running in redis mode (channel: ${REALTIME_CHANNEL})`);
  } catch (err) {
    console.warn(
      `Redis connection failed (${err.message}); falling back to local realtime bus`
    );
    await closeClientsOnly();
    busMode = 'local';
    redisConnected = false;
  }

  return getBusStatus();
}

function publishRealtimeEvent(eventType, payload) {
  if (busMode === 'redis' && pubClient && pubClient.status === 'ready') {
    const serialized = JSON.stringify({ eventType, payload });
    pubClient.publish(REALTIME_CHANNEL, serialized).catch((err) => {
      console.warn('Redis publish failed, delivering locally:', err.message);
      localEmitter.emit('event', eventType, payload);
    });
    return;
  }

  localEmitter.emit('event', eventType, payload);
}

function subscribeRealtimeEvent(handler) {
  localEmitter.on('event', handler);
  return () => {
    localEmitter.off('event', handler);
  };
}

function getBusStatus() {
  return {
    mode: busMode,
    connected: busMode === 'redis' ? redisConnected : true
  };
}

async function closeClientsOnly() {
  const clients = [pubClient, subClient].filter(Boolean);
  pubClient = null;
  subClient = null;

  await Promise.all(
    clients.map(async (client) => {
      try {
        client.disconnect();
      } catch (err) {
        // Ignore teardown errors during shutdown.
      }
    })
  );
}

async function closeRealtimeBus() {
  unbindMatchEventsBridge();
  await closeClientsOnly();
  busMode = 'local';
  redisConnected = false;
}

module.exports = {
  initRealtimeBus,
  publishRealtimeEvent,
  subscribeRealtimeEvent,
  getBusStatus,
  closeRealtimeBus
};
