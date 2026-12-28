export const QUEUE = "advance";
export const BOSS = { superviseIntervalSeconds: 1, monitorIntervalSeconds: 1 };
/** `singleton`: one active job for each item. A worker without a heartbeat for 10 seconds loses its job. */
export const QUEUE_OPTIONS = { policy: "singleton" as const, retryLimit: 2, retryDelay: 1, heartbeatSeconds: 10, expireInSeconds: 600 };
