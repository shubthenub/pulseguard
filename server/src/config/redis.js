import { EventEmitter } from "node:events";
import { createClient } from "redis";

const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || "pulseguard";
export const STATS_CACHE_KEY = `${KEY_PREFIX}:stats`;
export const STATS_CACHE_TTL_SECONDS = 10;
export const EVENTS_CHANNEL = `${KEY_PREFIX}:events`;

const localEventBus = new EventEmitter();
let redisClient = null;
let redisSubscriber = null;
let isRedisReady = false;

/**
 * Initializes the Redis client and a dedicated Pub/Sub subscriber client.
 * Falls back to MongoDB and an in-process EventEmitter if Redis is unreachable.
 *
 * @returns {Promise<void>}
 */
export async function connectRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.warn("REDIS_URL not set; running without Redis cache/pubsub");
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
    console.warn("Redis unavailable, using fallback:", error.message);
  });

  try {
    await redisClient.connect();
    redisSubscriber = redisClient.duplicate();
    redisSubscriber.on("error", (error) => {
      console.warn("Redis subscriber error:", error.message);
    });
    await redisSubscriber.connect();
    await redisSubscriber.subscribe(EVENTS_CHANNEL, (message) => {
      localEventBus.emit("incident", message);
    });
  } catch (error) {
    isRedisReady = false;
    console.warn("Initial Redis connection failed, using fallback:", error.message);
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

/**
 * Publishes an incident lifecycle event to Redis Pub/Sub (or local bus fallback)
 * so connected SSE clients update immediately without polling.
 *
 * @param {object} eventPayload
 * @returns {Promise<void>}
 */
export async function publishErrorEvent(eventPayload) {
  const serialized = JSON.stringify(eventPayload);

  if (redisClient && isRedisReady) {
    try {
      await redisClient.publish(EVENTS_CHANNEL, serialized);
      return;
    } catch (error) {
      console.warn("Redis publish failed, emitting locally:", error.message);
    }
  }

  localEventBus.emit("incident", serialized);
}

/**
 * Subscribes a listener to incident events and returns an unsubscribe function.
 *
 * @param {(serializedPayload: string) => void} listener
 * @returns {() => void}
 */
export function subscribeToErrorEvents(listener) {
  localEventBus.on("incident", listener);
  return () => {
    localEventBus.off("incident", listener);
  };
}
