import { Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import type { JobHandler, JobName, JobRunner } from "./runner.js";

const QUEUE = "travel-jobs";

export class BullJobRunner implements JobRunner {
  private readonly connection: Redis;
  private readonly queue: Queue;
  constructor(redisUrl: string) {
    this.connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE, { connection: this.connection });
  }
  async enqueue(name: JobName, data: Record<string, string>, opts?: { delayMs?: number }) {
    await this.queue.add(name, data, {
      delay: opts?.delayMs,
      attempts: 5,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }
  async close() {
    await this.queue.close();
    await this.connection.quit();
  }
}

/** Starts the worker that consumes the queue. Runs in its own process (src/worker.ts). */
export function startWorker(redisUrl: string, handler: JobHandler): Worker {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  return new Worker(
    QUEUE,
    async (job: Job) => handler(job.name as JobName, job.data as Record<string, string>),
    { connection, concurrency: 4 },
  );
}
