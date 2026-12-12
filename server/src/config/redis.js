import { EventEmitter } from "node:events";
import { createClient } from "redis";

const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || "pulseguard";
const CHANNEL_PREFIX = `${KEY_PREFIX}:events`;

const localEventBus = new EventEmitter();
let redisClient = null;
let redisSubscriber = null;
let isRedisReady = false;

/**
 * Builds the per-project Redis Pub/Sub channel name so subscribers
 * only receive events for their active project.
 *
 * @param {string} projectId
 * @returns {string}
 */
function getProjectChannel(projectId) {
  return `${CHANNEL_PREFIX}:${projectId}`;
}

/**
 * Initializes the Redis publisher and pattern-subscriber clients for real-time Pub/Sub.
 * Falls back to an in-process EventEmitter if Redis is unreachable.
 *
 * @returns {Promise<void>}
 */
export async function connectRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.warn("REDIS_URL not set; using local EventEmitter for Pub/Sub");
    return;
  }

  redisClient = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy: (retries) => {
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
    console.warn("Redis unavailable, using local Pub/Sub fallback:", error.message);
  });

  try {
    await redisClient.connect();
    redisSubscriber = redisClient.duplicate();
    redisSubscriber.on("error", (error) => {
      console.warn("Redis subscriber error:", error.message);
    });
    await redisSubscriber.connect();
    await redisSubscriber.pSubscribe(`${CHANNEL_PREFIX}:*`, (message, channel) => {
      localEventBus.emit(channel, message);
    });
  } catch (error) {
    isRedisReady = false;
    console.warn("Initial Redis connection failed, using local Pub/Sub fallback:", error.message);
  }
}

/**
 * Publishes an incident lifecycle event to the project's Redis Pub/Sub channel
 * (or local EventEmitter fallback) so connected SSE clients update immediately.
 *
 * @param {string} projectId
 * @param {object} eventPayload
 * @returns {Promise<void>}
 */
export async function publishErrorEvent(projectId, eventPayload) {
  const channel = getProjectChannel(projectId);
  const serialized = JSON.stringify(eventPayload);

  if (redisClient && isRedisReady) {
    try {
      await redisClient.publish(channel, serialized);
      return;
    } catch (error) {
      console.warn("Redis publish failed, emitting locally:", error.message);
    }
  }

  localEventBus.emit(channel, serialized);
}

/**
 * Subscribes a listener to events for a specific projectId and returns an unsubscribe function.
 *
 * @param {string} projectId
 * @param {(serializedPayload: string) => void} listener
 * @returns {() => void}
 */
export function subscribeToProjectEvents(projectId, listener) {
  const channel = getProjectChannel(projectId);
  localEventBus.on(channel, listener);
  return () => {
    localEventBus.off(channel, listener);
  };
}
