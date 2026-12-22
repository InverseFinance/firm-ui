import { createNodeRedisClient, type WrappedNodeRedisClient } from "handy-redis";

// The Redis the server keeps its data in (REDIS_URL), e.g. the feedbacks and their limits: one client
// per server instance, connected on first use
let client: WrappedNodeRedisClient | undefined;

const connect = () => {
  const redis = createNodeRedisClient({
    url: process.env.REDIS_URL,
    retry_strategy: (options) => {
      if (options.error?.code === "ECONNREFUSED") return new Error("The server refused the connection");
      if (options.total_retry_time > 60 * 60 * 1000) return new Error("Retry time exhausted");
      // given up on: the commands waiting fail
      if (options.attempt > 10) return undefined;
      // reconnect after
      return Math.min(options.attempt * 100, 3000);
    },
  });

  redis.nodeRedis.on("error", (error: Error & { code?: string }) => {
    console.log("Redis Client Error", error);
    // given up on (retry_strategy) and closed: the next request connects again
    if (error.code === "CONNECTION_BROKEN" && client === redis) client = undefined;
  });

  return redis;
};

export const getRedisClient = (): WrappedNodeRedisClient => (client ??= connect());
