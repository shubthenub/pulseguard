import { createClient } from "redis";

export const STATS_CACHE_KEY = "pulseguard:stats";
export const STATS_CACHE_TTL_SECONDS = 10;

let redisClient = null;
let isRedisReady = false;

/**
 * Initializes the Redis client using REDIS_URL.
 * If Redis is unreachable, logs a warning and allows the server to fall back to MongoDB.
 *
 * @returns {Promise<void>}
 */
export async function connectRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.warn("REDIS_URL not set; running without Redis cache");
    return;
  }

  redisClient = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy: (retries) => {
        // Stop reconnecting aggressively during local dev if Redis is offline.
        if (retries > 3) {
          return false;
        }
        return Math.min(retries * 200, 1000);
      },
    },
  });

  redisClient.on("ready", () => {
    isRedisReady = true;
    console.log("Connected to Redis");
  });

  redisClient.on("error", (error) => {
    isRedisReady = false;
    console.warn("Redis unavailable, using MongoDB fallback:", error.message);
  });

  try {
    await redisClient.connect();
  } catch (error) {
    isRedisReady = false;
    console.warn("Initial Redis connection failed, continuing without cache:", error.message);
  }
}

/**
 * Reads cached JSON stats from Redis if available.
 *
 * @returns {Promise<object | null>} Parsed stats object or null on miss/unavailable.
 */
export async function getCachedStats() {
  if (!redisClient || !isRedisReady) {
    return null;
  }

  try {
    const rawValue = await redisClient.get(STATS_CACHE_KEY);
    if (!rawValue) {
      return null;
    }
    return JSON.parse(rawValue);
  } catch (error) {
    console.warn("Redis read failed:", error.message);
    return null;
  }
}

/**
 * Stores stats JSON in Redis with a 10-second TTL.
 *
 * @param {object} stats - Summary counts object to cache.
 * @returns {Promise<void>}
 */
export async function setCachedStats(stats) {
  if (!redisClient || !isRedisReady) {
    return;
  }

  try {
    await redisClient.set(STATS_CACHE_KEY, JSON.stringify(stats), {
      EX: STATS_CACHE_TTL_SECONDS,
    });
  } catch (error) {
    console.warn("Redis write failed:", error.message);
  }
}

/**
 * Deletes the cached stats key so the next stats read computes fresh counts.
 *
 * @returns {Promise<void>}
 */
export async function invalidateStatsCache() {
  if (!redisClient || !isRedisReady) {
    return;
  }

  try {
    await redisClient.del(STATS_CACHE_KEY);
  } catch (error) {
    console.warn("Redis invalidation failed:", error.message);
  }
}

