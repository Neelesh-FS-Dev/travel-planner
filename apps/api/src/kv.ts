// Key-value store used for rate limits, cache, quotas and short-lived job records.
import { Redis } from "ioredis";

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Sets only if the key is absent. Returns true when the key was set. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  /** Increments and sets the TTL on first increment. Returns the new count. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  del(key: string): Promise<void>;
  close(): Promise<void>;
}

export class MemoryKV implements KV {
  private data = new Map<string, { value: string; expiresAt: number }>();
  private live(key: string): { value: string; expiresAt: number } | undefined {
    const e = this.data.get(key);
    if (e && e.expiresAt <= Date.now()) {
      this.data.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string) {
    return this.live(key)?.value ?? null;
  }
  async set(key: string, value: string, ttl: number) {
    this.data.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
  }
  async setNx(key: string, value: string, ttl: number) {
    if (this.live(key)) return false;
    await this.set(key, value, ttl);
    return true;
  }
  async incr(key: string, ttl: number) {
    const e = this.live(key);
    if (!e) {
      await this.set(key, "1", ttl);
      return 1;
    }
    const n = Number(e.value) + 1;
    e.value = String(n);
    return n;
  }
  async del(key: string) {
    this.data.delete(key);
  }
  async close() {
    this.data.clear();
  }
}

export class RedisKV implements KV {
  constructor(private readonly redis: Redis) {}
  async get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttl: number) {
    await this.redis.set(key, value, "EX", ttl);
  }
  async setNx(key: string, value: string, ttl: number) {
    return (await this.redis.set(key, value, "EX", ttl, "NX")) === "OK";
  }
  async incr(key: string, ttl: number) {
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, ttl);
    return n;
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async close() {
    await this.redis.quit();
  }
}

export function createKV(driver: "redis" | "memory", redisUrl: string): KV {
  if (driver === "memory") return new MemoryKV();
  return new RedisKV(new Redis(redisUrl, { maxRetriesPerRequest: 2, enableOfflineQueue: false, lazyConnect: false }));
}
