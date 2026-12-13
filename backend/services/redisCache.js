const crypto = require('crypto');
const redis = require('ioredis');

const RELEASE_LOCK_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const generateLockToken = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : crypto.randomBytes(16).toString('hex');

const withJitterTtl = (ttlSeconds = 300, jitterSeconds = 0) => {
  const base = Math.max(1, Number(ttlSeconds) || 300);
  const jitter = Math.max(0, Number(jitterSeconds) || 0);
  if (jitter === 0) return base;
  return base + Math.floor(Math.random() * (jitter + 1));
};

const globToRegExp = (pattern) => {
  const escaped = String(pattern || '').replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`);
};

class RedisCacheService {
  constructor() {
    this.client = null;
    this.isEnabled = false;
    this.memoryCache = new Map();
    this.memoryLocks = new Map();
    this.inflightLoads = new Map();
    this.cleanupTimer = null;
    this.initialize();
  }

  async initialize() {
    if (process.env.REDIS_URL && process.env.NODE_ENV === 'production') {
      try {
        this.client = new redis(process.env.REDIS_URL, {
          retryDelayOnFailover: 100,
          maxRetriesPerRequest: 1,
          lazyConnect: true,
          keepAlive: 30000,
          connectTimeout: 5000,
          commandTimeout: 2000,
        });

        await this.client.ping();
        this.isEnabled = true;
        console.log('✅ Redis cache enabled');

        this.client.on('error', () => {
          console.warn('⚠️ Redis error, falling back to memory cache');
          this.client = null;
          this.setupMemoryFallback();
        });
      } catch (error) {
        console.warn('⚠️ Redis not available, using memory cache');
        this.client = null;
        this.setupMemoryFallback();
      }
    } else {
      console.log('📦 Using memory cache (Redis disabled in development)');
      this.setupMemoryFallback();
    }
  }

  setupMemoryFallback() {
    if (!this.memoryCache) this.memoryCache = new Map();
    this.isEnabled = true;

    if (!this.cleanupTimer) {
      this.cleanupTimer = setInterval(() => {
        const now = Date.now();
        for (const [k, entry] of this.memoryCache.entries()) {
          if (!entry || now >= entry.expiry) {
            this.memoryCache.delete(k);
          }
        }
        for (const [lk, lockEntry] of this.memoryLocks.entries()) {
          if (!lockEntry || now >= lockEntry.expiresAt) {
            this.memoryLocks.delete(lk);
          }
        }
        if (this.memoryCache.size > 2000) {
          this.memoryCache.clear();
          console.log('🧹 Memory cache cleared');
        }
      }, 5 * 60 * 1000);
      if (typeof this.cleanupTimer.unref === 'function') {
        this.cleanupTimer.unref();
      }
    }
  }

  async get(key, defaultValue = null) {
    if (!this.isEnabled) return defaultValue;

    try {
      if (this.client) {
        const value = await this.client.get(key);
        return value ? JSON.parse(value) : defaultValue;
      }
      const entry = this.memoryCache.get(key);
      if (!entry) return defaultValue;
      if (Date.now() >= entry.expiry) {
        this.memoryCache.delete(key);
        return defaultValue;
      }
      return entry.data;
    } catch (error) {
      console.warn(`Cache get error for key ${key}:`, error.message);
      return defaultValue;
    }
  }

  async set(key, value, ttlSeconds = 300, options = {}) {
    if (!this.isEnabled) return false;

    try {
      const effectiveTtl = withJitterTtl(ttlSeconds, options?.jitterSeconds ?? 0);
      const serialized = JSON.stringify(value);

      if (this.client) {
        await this.client.setex(key, effectiveTtl, serialized);
      } else {
        this.memoryCache.set(key, {
          data: value,
          expiry: Date.now() + effectiveTtl * 1000,
        });
      }
      return true;
    } catch (error) {
      console.warn(`Cache set error for key ${key}:`, error.message);
      return false;
    }
  }

  async del(key) {
    if (!this.isEnabled) return false;

    try {
      if (this.client) {
        await this.client.del(key);
      } else {
        this.memoryCache.delete(key);
      }
      return true;
    } catch (error) {
      console.warn(`Cache delete error for key ${key}:`, error.message);
      return false;
    }
  }

  async clearPattern(pattern) {
    if (!this.isEnabled) return false;
    try {
      const normalized = String(pattern || '').includes('*') ? pattern : `${pattern}*`;
      if (this.client) {
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.client.scan(cursor, 'MATCH', normalized, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.client.del(...keys);
          }
        } while (cursor !== '0');
      } else {
        const regex = globToRegExp(normalized);
        for (const key of this.memoryCache.keys()) {
          if (regex.test(key)) this.memoryCache.delete(key);
        }
      }
      return true;
    } catch (error) {
      console.warn('Cache pattern delete error:', error.message);
      return false;
    }
  }

  async acquireLock(lockKey, lockTtlMs = 5000) {
    const token = generateLockToken();
    const ttlMs = Math.max(100, Number(lockTtlMs) || 5000);
    if (this.client) {
      try {
        const ok = await this.client.set(lockKey, token, 'PX', ttlMs, 'NX');
        return ok === 'OK' ? token : null;
      } catch (error) {
        console.warn('Redis lock acquire fallback:', error.message);
      }
    }
    const now = Date.now();
    const existing = this.memoryLocks.get(lockKey);
    if (!existing || existing.expiresAt <= now) {
      this.memoryLocks.set(lockKey, { token, expiresAt: now + ttlMs });
      return token;
    }
    return null;
  }

  async releaseLock(lockKey, token) {
    if (!token) return false;
    if (this.client) {
      try {
        await this.client.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
        return true;
      } catch (error) {
        console.warn('Redis lock release error:', error.message);
      }
    }
    const existing = this.memoryLocks.get(lockKey);
    if (existing && existing.token === token) {
      this.memoryLocks.delete(lockKey);
      return true;
    }
    return false;
  }

  async getOrSet(key, loader, options = {}) {
    if (typeof loader !== 'function') {
      throw new TypeError('redisCache.getOrSet requires a loader function');
    }
    const sentinel = Symbol('cache_miss');
    const cached = await this.get(key, sentinel);
    if (cached !== sentinel) {
      return cached;
    }

    if (this.inflightLoads.has(key)) {
      return this.inflightLoads.get(key);
    }

    const ttlSeconds = options.ttlSeconds ?? 300;
    const lockTtlMs = options.lockTtlMs ?? 5000;
    const jitterSeconds = options.jitterSeconds ?? 15;
    const retryDelayMs = options.retryDelayMs ?? 50;
    const maxWaitMs = options.maxWaitMs ?? 2500;
    const lockKey = `lock:${key}`;

    const promise = (async () => {
      const deadline = Date.now() + maxWaitMs;
      while (true) {
        const token = await this.acquireLock(lockKey, lockTtlMs);
        if (token) {
          try {
            const recheck = await this.get(key, sentinel);
            if (recheck !== sentinel) {
              return recheck;
            }
            const value = await loader();
            if (value !== undefined) {
              await this.set(key, value, ttlSeconds, { jitterSeconds });
            }
            return value;
          } finally {
            await this.releaseLock(lockKey, token);
          }
        }

        if (Date.now() >= deadline) {
          const fresh = await loader();
          if (fresh !== undefined) {
            await this.set(key, fresh, ttlSeconds, { jitterSeconds });
          }
          return fresh;
        }

        const jitterWait = Math.floor(Math.random() * 30);
        await sleep(retryDelayMs + jitterWait);

        const populated = await this.get(key, sentinel);
        if (populated !== sentinel) {
          return populated;
        }
      }
    })().finally(() => {
      this.inflightLoads.delete(key);
    });

    this.inflightLoads.set(key, promise);
    return promise;
  }

  async cacheUser(userId, userData, ttl = 600) {
    return this.set(`user:${userId}`, userData, ttl, { jitterSeconds: 30 });
  }

  async getUser(userId) {
    return this.get(`user:${userId}`);
  }

  async cacheDoctors(filters, doctors, ttl = 300) {
    const key = `doctors:${JSON.stringify(filters)}`;
    return this.set(key, doctors, ttl, { jitterSeconds: 20 });
  }

  async getDoctors(filters) {
    const key = `doctors:${JSON.stringify(filters)}`;
    return this.get(key);
  }

  async cacheAppointments(userId, appointments, ttl = 60) {
    return this.set(`appointments:${userId}`, appointments, ttl, { jitterSeconds: 5 });
  }

  async getAppointments(userId) {
    return this.get(`appointments:${userId}`);
  }

  async invalidateUser(userId) {
    await this.del(`user:${userId}`);
    await this.del(`appointments:${userId}`);
  }

  async mget(keys) {
    if (!this.isEnabled || !this.client) return {};

    try {
      const values = await this.client.mget(keys);
      const result = {};
      keys.forEach((key, index) => {
        if (values[index]) {
          result[key] = JSON.parse(values[index]);
        }
      });
      return result;
    } catch (error) {
      console.warn('Batch get error:', error.message);
      return {};
    }
  }

  async flushAll() {
    if (!this.isEnabled) return false;

    try {
      if (this.client) {
        await this.client.flushall();
      } else {
        this.memoryCache.clear();
      }
      return true;
    } catch (error) {
      console.warn('Cache flush error:', error.message);
      return false;
    }
  }

  getStats() {
    return {
      enabled: this.isEnabled,
      type: this.client ? 'redis' : 'memory',
      memorySize: this.memoryCache?.size || 0,
      activeLocks: this.memoryLocks?.size || 0,
    };
  }
}

module.exports = new RedisCacheService();
