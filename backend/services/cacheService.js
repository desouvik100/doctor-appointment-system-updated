const crypto = require('crypto');

let redis = null;
let useRedis = false;
const memoryCache = new Map();
const memoryLocks = new Map();
const inflightLoads = new Map();
const CACHE_TTL = 60;
const RELEASE_LOCK_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const generateLockToken = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : crypto.randomBytes(16).toString('hex');

const withJitterTtl = (ttlSeconds = CACHE_TTL, jitterSeconds = 0) => {
  const base = Math.max(1, Number(ttlSeconds) || CACHE_TTL);
  const jitter = Math.max(0, Number(jitterSeconds) || 0);
  if (jitter === 0) return base;
  return base + Math.floor(Math.random() * (jitter + 1));
};

const globToRegExp = (pattern) => {
  const escaped = String(pattern || '').replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`);
};

async function initializeRedis() {
  if (!process.env.REDIS_URL) {
    console.log('📦 Using in-memory cache (REDIS_URL not configured)');
    return false;
  }

  try {
    const Redis = require('ioredis');
    redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      retryDelayOnFailover: 100,
      lazyConnect: true,
      connectTimeout: 5000,
      retryStrategy: (times) => {
        if (times > 3) {
          console.warn('⚠️ Redis unavailable after 3 retries — switching to in-memory cache');
          useRedis = false;
          return null;
        }
        return Math.min(times * 200, 1000);
      },
      enableOfflineQueue: false,
    });

    redis.on('error', (err) => {
      if (useRedis) {
        console.warn('⚠️ Redis error — falling back to in-memory cache:', err.message);
      }
      useRedis = false;
    });

    redis.on('connect', () => {
      console.log('✅ Redis connected successfully');
      useRedis = true;
    });

    await redis.connect();
    useRedis = true;
    console.log('✅ Redis cache initialized');
    return true;
  } catch (e) {
    console.warn('⚠️ Redis connection failed, using in-memory cache:', e.message);
    useRedis = false;
    if (redis) {
      try { redis.disconnect(); } catch (_) {}
      redis = null;
    }
    return false;
  }
}

async function get(key) {
  try {
    if (useRedis && redis) {
      const value = await redis.get(key);
      return value ? JSON.parse(value) : null;
    }
    const item = memoryCache.get(key);
    if (item && Date.now() < item.expiry) {
      return item.data;
    }
    memoryCache.delete(key);
    return null;
  } catch (error) {
    console.error('Cache get error:', error.message);
    return null;
  }
}

async function set(key, value, ttl = CACHE_TTL, options = {}) {
  try {
    const effectiveTtl = withJitterTtl(ttl, options?.jitterSeconds ?? 0);
    if (useRedis && redis) {
      await redis.setex(key, effectiveTtl, JSON.stringify(value));
      return true;
    }
    if (memoryCache.size > 5000) {
      const now = Date.now();
      for (const [k, entry] of memoryCache.entries()) {
        if (!entry || now >= entry.expiry) memoryCache.delete(k);
      }
      if (memoryCache.size > 5000) memoryCache.clear();
    }
    memoryCache.set(key, {
      data: value,
      expiry: Date.now() + effectiveTtl * 1000,
    });
    return true;
  } catch (error) {
    console.error('Cache set error:', error.message);
    return false;
  }
}

async function del(key) {
  try {
    if (useRedis && redis) {
      await redis.del(key);
      return true;
    }
    memoryCache.delete(key);
    return true;
  } catch (error) {
    console.error('Cache delete error:', error.message);
    return false;
  }
}

async function acquireLock(lockKey, lockTtlMs = 5000) {
  const token = generateLockToken();
  const ttlMs = Math.max(100, Number(lockTtlMs) || 5000);
  if (useRedis && redis) {
    try {
      const ok = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
      return ok === 'OK' ? token : null;
    } catch (error) {
      console.warn('Cache lock acquire fallback:', error.message);
    }
  }
  const existing = memoryLocks.get(lockKey);
  const now = Date.now();
  if (!existing || existing.expiresAt <= now) {
    memoryLocks.set(lockKey, { token, expiresAt: now + ttlMs });
    return token;
  }
  return null;
}

async function releaseLock(lockKey, token) {
  if (!token) return false;
  if (useRedis && redis) {
    try {
      await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
      return true;
    } catch (error) {
      console.warn('Cache lock release error:', error.message);
    }
  }
  const existing = memoryLocks.get(lockKey);
  if (existing && existing.token === token) {
    memoryLocks.delete(lockKey);
    return true;
  }
  return false;
}

/**
 * Per-key atomic cache lock + singleflight loader to prevent cache stampedes.
 */
async function getOrSet(key, loader, options = {}) {
  if (typeof loader !== 'function') {
    throw new TypeError('cacheService.getOrSet requires a loader function');
  }

  const cached = await get(key);
  if (cached !== null && cached !== undefined) {
    return cached;
  }

  if (inflightLoads.has(key)) {
    return inflightLoads.get(key);
  }

  const ttlSeconds = options.ttlSeconds ?? CACHE_TTL;
  const lockTtlMs = options.lockTtlMs ?? 5000;
  const jitterSeconds = options.jitterSeconds ?? 5;
  const retryDelayMs = options.retryDelayMs ?? 50;
  const maxWaitMs = options.maxWaitMs ?? 2500;
  const lockKey = `lock:${key}`;

  const promise = (async () => {
    const deadline = Date.now() + maxWaitMs;
    while (true) {
      const token = await acquireLock(lockKey, lockTtlMs);
      if (token) {
        try {
          const secondCheck = await get(key);
          if (secondCheck !== null && secondCheck !== undefined) {
            return secondCheck;
          }
          const value = await loader();
          if (value !== undefined) {
            await set(key, value, ttlSeconds, { jitterSeconds });
          }
          return value;
        } finally {
          await releaseLock(lockKey, token);
        }
      }

      if (Date.now() >= deadline) {
        const fresh = await loader();
        if (fresh !== undefined) {
          await set(key, fresh, ttlSeconds, { jitterSeconds });
        }
        return fresh;
      }

      const jitterWait = Math.floor(Math.random() * 30);
      await sleep(retryDelayMs + jitterWait);

      const populated = await get(key);
      if (populated !== null && populated !== undefined) {
        return populated;
      }
    }
  })().finally(() => {
    inflightLoads.delete(key);
  });

  inflightLoads.set(key, promise);
  return promise;
}

async function clearPattern(pattern) {
  try {
    const normalized = String(pattern || '').includes('*') ? pattern : `${pattern}*`;
    if (useRedis && redis) {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', normalized, 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys);
        }
      } while (cursor !== '0');
      return true;
    }
    const regex = globToRegExp(normalized);
    for (const key of memoryCache.keys()) {
      if (regex.test(key)) {
        memoryCache.delete(key);
      }
    }
    return true;
  } catch (error) {
    console.error('Cache clear error:', error.message);
    return false;
  }
}

function cacheMiddleware(ttl = CACHE_TTL) {
  return async (req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }

    // Never share authenticated user caches across different accounts
    const scope = req.user?.id || req.user?._id ? `u:${req.user.id || req.user._id}:` : 'public:';
    if (req.headers?.authorization && !req.user?.id && !req.user?._id) {
      return next();
    }

    const key = `${scope}route:${req.originalUrl}`;
    const cached = await get(key);

    if (cached) {
      return res.json(cached);
    }
    const originalJson = res.json.bind(res);

    res.json = async (data) => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        await set(key, data, ttl, { jitterSeconds: 3 });
      }
      return originalJson(data);
    };

    next();
  };
}

function getStats() {
  return {
    type: useRedis ? 'redis' : 'memory',
    connected: useRedis ? (redis?.status === 'ready') : true,
    memorySize: memoryCache.size,
    activeLocks: memoryLocks.size,
  };
}

module.exports = {
  initializeRedis,
  get,
  set,
  del,
  getOrSet,
  acquireLock,
  releaseLock,
  clearPattern,
  cacheMiddleware,
  getStats,
};
