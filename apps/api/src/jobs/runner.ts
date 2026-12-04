// Background jobs. Production uses BullMQ (see worker.ts); tests and dev run jobs inline.
export type JobName = "export" | "hard_delete";

export interface JobRunner {
  enqueue(name: JobName, data: Record<string, string>, opts?: { delayMs?: number }): Promise<void>;
  close(): Promise<void>;
}

export type JobHandler = (name: JobName, data: Record<string, string>) => Promise<void>;

export class InlineJobRunner implements JobRunner {
  /** Delayed jobs are not run inline; tests call the handler directly to simulate the delay passing. */
  readonly delayed: { name: JobName; data: Record<string, string>; delayMs: number }[] = [];
  constructor(private readonly handler: JobHandler) {}
  async enqueue(name: JobName, data: Record<string, string>, opts?: { delayMs?: number }) {
    if (opts?.delayMs) {
      this.delayed.push({ name, data, delayMs: opts.delayMs });
      return;
    }
    await this.handler(name, data);
  }
  async close() {}
}
