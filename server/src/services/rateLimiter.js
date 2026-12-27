// Sliding-window timestamps keyed by "matchId:userId".
// Unlike a fixed window (which lets a user send 5 messages at 0:09 and 5 more at 0:11),
// a sliding window checks the exact trailing windowMs before every message.
const buckets = new Map();
const CLEANUP_INTERVAL_MS = 60000;

const cleanupTimer = setInterval(() => {
  const cutoff = Date.now() - CLEANUP_INTERVAL_MS;
  for (const [key, timestamps] of buckets.entries()) {
    const active = timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      buckets.set(key, active);
    }
  }
}, CLEANUP_INTERVAL_MS);

// Do not keep Node alive solely for background rate-limit cleanup (important for tests/shutdown).
if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

function checkChatRateLimit(key, limit = 5, windowMs = 10000) {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = buckets.get(key) || [];
  const active = existing.filter((ts) => ts > windowStart);

  if (active.length >= limit) {
    const oldest = active[0];
    const retryAfterMs = Math.max(1, oldest + windowMs - now);
    buckets.set(key, active);
    return { allowed: false, retryAfterMs };
  }

  active.push(now);
  buckets.set(key, active);

  return {
    allowed: true,
    remaining: limit - active.length
  };
}

function resetRateLimits() {
  buckets.clear();
}

module.exports = {
  checkChatRateLimit,
  resetRateLimits
};
